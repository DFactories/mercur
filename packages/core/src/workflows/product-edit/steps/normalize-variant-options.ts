import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ProductChangeActionType, ProductChangeStatus } from "@mercurjs/types"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

import {
  loadProductAxisState,
  type ProductAxisState,
} from "../../product-attribute/utils/load-product-axis-state"
import { normalizeMatchText } from "../../../utils/normalize-match-text"
import {
  type AxisOption,
  DEFAULT_OPTION_TITLE,
  DEFAULT_OPTION_VALUE,
} from "../../product-attribute/utils/variant-axes"

export const VARIANT_OPTIONS_MISMATCH_MESSAGE =
  "apiErrors.product.variantOptionsMismatch"
export const OPTION_VALUE_MISSING_MESSAGE =
  "apiErrors.product.optionValueMissing"

type VariantOperation =
  | { type: "add"; variant: Record<string, unknown> }
  | { type: "update"; variant_id: string; fields: Record<string, unknown> }
  | { type: "remove"; variant_id: string }

const asOptionMap = (value: unknown): Record<string, string> | undefined =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([k, v]) => [
          k,
          String(v ?? ""),
        ]),
      )
    : undefined

/**
 * Checks the options a variant is saved with against the product's own axes
 * before the edit is recorded, so a store reads why it was refused instead of
 * Medusa's "Product has 5 option values but there were 4 provided" — and adds
 * the `__default__` placeholder the forms never show.
 */
export const normalizeVariantOptions = (
  options: AxisOption[],
  given: Record<string, string>,
): Record<string, string> => {
  // Matched in one spelling and written back in the product's own: an option
  // saved as «کارتن ۵۰۰ عددی» before input was normalized is the
  // «کارتن 500 عددی» a store types now, and Medusa compares exact strings.
  const optionByKey = new Map(
    options.map((o) => [normalizeMatchText(o.title), o] as const),
  )
  const normalized: Record<string, string> = {}
  const unknown: string[] = []
  for (const [title, value] of Object.entries(given)) {
    const option = optionByKey.get(normalizeMatchText(title))
    if (!option) {
      unknown.push(title)
      continue
    }
    normalized[option.title] = value
  }

  if (
    options.some((o) => o.title === DEFAULT_OPTION_TITLE) &&
    normalized[DEFAULT_OPTION_TITLE] === undefined
  ) {
    normalized[DEFAULT_OPTION_TITLE] = DEFAULT_OPTION_VALUE
  }

  const missing = options.filter((o) => normalized[o.title] === undefined)

  if (missing.length || unknown.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      VARIANT_OPTIONS_MISMATCH_MESSAGE,
    )
  }

  for (const option of options) {
    const allowed = option.allowed_value_ids?.length
      ? option.values.filter((v) => option.allowed_value_ids!.includes(v.id))
      : option.values
    const wanted = normalizeMatchText(normalized[option.title])
    const match = allowed.find((v) => normalizeMatchText(v.value) === wanted)
    if (!match) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        OPTION_VALUE_MISSING_MESSAGE,
      )
    }
    normalized[option.title] = match.value
  }

  return normalized
}

type OpenAction = { action: string; details?: Record<string, unknown> | null }

/**
 * A product whose only option is the placeholder holds one variant: a second
 * one gets the same `__default__` value, and Medusa refuses it only when the
 * change is applied, after the product update, whose rollback does not bring
 * images, tags or categories back.
 */
export const refuseSecondPlaceholderVariant = async (
  container: MedusaContainer,
  productId: string,
  { removed, adds }: { removed: Set<unknown>; adds: unknown[] },
  state?: ProductAxisState,
) => {
  if (!adds.length) {
    return
  }
  const { options, variants } =
    state ?? (await loadProductAxisState(container, productId))
  if (options.length !== 1 || options[0].title !== DEFAULT_OPTION_TITLE) {
    return
  }

  const live = variants.filter((v) => !removed.has(v.id))
  if (live.length + adds.length <= 1) {
    return
  }

  const titleOf = (variant: unknown) =>
    String((variant as { title?: unknown } | undefined)?.title ?? "")
  let taken = titleOf(adds[0])
  if (live.length) {
    const { data } = await container
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({ entity: "variant", fields: ["title"], filters: { id: live[0].id } })
    taken = titleOf(data[0])
  }
  // Medusa's own sentence, which both panels already translate.
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `Variant (${taken}) with provided options already exists.`,
  )
}

// Every store's pending adds take the place, since any of them may be confirmed
// first; only the filing store's own removals free it.
const refuseSecondPlaceholderVariantOnFiling = async (
  container: MedusaContainer,
  productId: string,
  state: ProductAxisState,
  operations: VariantOperation[],
  openActions: OpenAction[],
) => {
  const requested = operations.flatMap((op) =>
    op.type === "add" ? [op.variant] : [],
  )
  if (!requested.length) {
    return
  }

  const { data: pending } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({
      entity: "product_change",
      fields: ["actions.action", "actions.details"],
      filters: { product_id: productId, status: ProductChangeStatus.PENDING },
    })
  const pendingAdds = (pending as { actions?: OpenAction[] }[])
    .flatMap((change) => change.actions ?? [])
    .filter((a) => a.action === ProductChangeActionType.VARIANT_ADD)
    .map((a) => a.details?.variant)

  await refuseSecondPlaceholderVariant(
    container,
    productId,
    {
      removed: new Set<unknown>([
        ...operations.flatMap((op) =>
          op.type === "remove" ? [op.variant_id] : [],
        ),
        ...openActions
          .filter((a) => a.action === ProductChangeActionType.VARIANT_REMOVE)
          .map((a) => a.details?.variant_id),
      ]),
      adds: [...pendingAdds, ...requested],
    },
    state,
  )
}

export const normalizeVariantOptionsStepId = "pc-normalize-variant-options"

export const normalizeVariantOptionsStep = createStep(
  normalizeVariantOptionsStepId,
  async (
    input: {
      product_id: string
      operations: VariantOperation[]
      open_actions?: OpenAction[]
    },
    { container },
  ) => {
    // Every add, even one sent without options: Medusa checks a variant's
    // options only when some are given, so one sent with none is made with none.
    const touchesOptions = input.operations.some(
      (op) =>
        op.type === "add" ||
        (op.type === "update" && asOptionMap(op.fields.options)),
    )

    if (!touchesOptions) {
      return new StepResponse(input.operations)
    }

    const state = await loadProductAxisState(container, input.product_id)
    const { options } = state

    const operations = input.operations.map((op) => {
      if (op.type === "add") {
        return {
          ...op,
          variant: {
            ...op.variant,
            options: normalizeVariantOptions(
              options,
              asOptionMap(op.variant.options) ?? {},
            ),
          },
        }
      }
      if (op.type === "update") {
        const given = asOptionMap(op.fields.options)
        return given
          ? {
              ...op,
              fields: {
                ...op.fields,
                options: normalizeVariantOptions(options, given),
              },
            }
          : op
      }
      return op
    })

    await refuseSecondPlaceholderVariantOnFiling(
      container,
      input.product_id,
      state,
      input.operations,
      input.open_actions ?? [],
    )

    return new StepResponse(operations)
  },
)
