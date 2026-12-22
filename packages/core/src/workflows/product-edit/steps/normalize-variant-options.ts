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

export const asOptionMap = (value: unknown): Record<string, string> | undefined =>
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

export const VARIANT_OPTIONS_REQUESTED_MESSAGE =
  "apiErrors.product.variantOptionsRequested"

/**
 * A variant, live or asked for, that holds a combination of values. One
 * filed by another store's request is `hidden`: a refusal does not name it.
 */
type Holder = {
  variant_id?: string
  title?: unknown
  options?: unknown
  hidden?: boolean
}

const refuseTaken = async (container: MedusaContainer, holder: Holder) => {
  if (holder.hidden) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      VARIANT_OPTIONS_REQUESTED_MESSAGE,
    )
  }
  let title = holder.title
  if (holder.variant_id) {
    const { data } = await container
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({
        entity: "variant",
        fields: ["title"],
        filters: { id: holder.variant_id },
      })
    title = (data[0] as { title?: unknown } | undefined)?.title
  }
  // Medusa's own sentence, which both panels already translate.
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `Variant (${String(title ?? "")}) with provided options already exists.`,
  )
}

/**
 * A product whose only option is the placeholder holds one variant: a second
 * one gets the same `__default__` value, and Medusa refuses it only when the
 * change is applied, after the product update, whose rollback does not bring
 * images, tags or categories back. Counted, not compared: a variant made
 * before every add carried the placeholder holds the place with no value.
 */
export const refuseSecondPlaceholderVariant = async (
  container: MedusaContainer,
  productId: string,
  { removed, adds }: { removed: Set<unknown>; adds: Holder[] },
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
  await refuseTaken(container, live.length ? { variant_id: live[0].id } : adds[0])
}

// One key per combination; none when a value is missing, which Medusa never
// counts as a match.
const combinationOf = (options: AxisOption[], given: unknown) => {
  const byTitle = new Map(
    Object.entries(asOptionMap(given) ?? {}).map(([title, value]) => [
      normalizeMatchText(title),
      normalizeMatchText(value),
    ]),
  )
  const values = options.map((o) => byTitle.get(normalizeMatchText(o.title)))
  return values.length && values.every((v) => v !== undefined)
    ? JSON.stringify(values)
    : null
}

/**
 * A new or changed variant may not take a combination a live variant (other
 * than itself, and not being removed) or another one asked for already holds.
 * Medusa compares live variants only, and when the change is applied, after
 * the product update; two adds in one apply it does not compare at all.
 * Candidates are checked in order, each holding its place for the next.
 */
export const refuseTakenCombinations = async (
  container: MedusaContainer,
  productId: string,
  {
    removed,
    held,
    candidates,
  }: { removed: Set<unknown>; held: Holder[]; candidates: Holder[] },
  state?: ProductAxisState,
) => {
  if (!candidates.length) {
    return
  }
  const { options, variants } =
    state ?? (await loadProductAxisState(container, productId))
  const taken: Holder[] = [
    ...variants
      .filter((v) => !removed.has(v.id))
      .map((v) => ({ variant_id: v.id, options: v.options })),
    ...held,
  ]
  for (const candidate of candidates) {
    const key = combinationOf(options, candidate.options)
    const holder =
      key &&
      taken.find(
        (h) =>
          !(candidate.variant_id && h.variant_id === candidate.variant_id) &&
          combinationOf(options, h.options) === key,
      )
    if (holder) {
      await refuseTaken(container, holder)
    }
    taken.push(candidate)
  }
}

// Every store's pending adds take their place, since any of them may be
// confirmed first; only the filing store's own removals free one.
const refuseTakenVariantsOnFiling = async (
  container: MedusaContainer,
  productId: string,
  state: ProductAxisState,
  operations: VariantOperation[],
  openActions: OpenAction[],
  changeId: string | null | undefined,
) => {
  const requested: Holder[] = operations.flatMap((op) =>
    op.type === "add"
      ? [{ title: op.variant.title, options: op.variant.options }]
      : [],
  )
  if (!requested.length) {
    return
  }

  const { data: pending } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({
      entity: "product_change",
      fields: ["id", "actions.action", "actions.details"],
      filters: { product_id: productId, status: ProductChangeStatus.PENDING },
    })
  const addsOf = (actions: OpenAction[]) =>
    actions
      .filter((a) => a.action === ProductChangeActionType.VARIANT_ADD)
      .map((a) => (a.details?.variant ?? {}) as Record<string, unknown>)
  const own: Holder[] = addsOf(openActions).map((v) => ({
    title: v.title,
    options: v.options,
  }))
  const others: Holder[] = (pending as { id: string; actions?: OpenAction[] }[])
    .filter((change) => change.id !== changeId)
    .flatMap((change) => addsOf(change.actions ?? []))
    .map((v) => ({ options: v.options, hidden: true }))

  const removed = new Set<unknown>([
    ...operations.flatMap((op) => (op.type === "remove" ? [op.variant_id] : [])),
    ...openActions
      .filter((a) => a.action === ProductChangeActionType.VARIANT_REMOVE)
      .map((a) => a.details?.variant_id),
  ])

  await refuseSecondPlaceholderVariant(
    container,
    productId,
    { removed, adds: [...own, ...others, ...requested] },
    state,
  )
  await refuseTakenCombinations(
    container,
    productId,
    { removed, held: [...own, ...others], candidates: requested },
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
      change_id?: string | null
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

    await refuseTakenVariantsOnFiling(
      container,
      input.product_id,
      state,
      operations,
      input.open_actions ?? [],
      input.change_id,
    )

    return new StepResponse(operations)
  },
)
