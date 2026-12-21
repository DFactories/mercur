import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

import { loadProductAxisState } from "../../product-attribute/utils/load-product-axis-state"
import type { AxisOption } from "../../product-attribute/utils/variant-axes"
import {
  asOptionMap,
  normalizeVariantOptions,
  refuseSecondPlaceholderVariant,
  refuseTakenCombinations,
} from "./normalize-variant-options"

export const REQUEST_VARIANT_VALUES_STALE_MESSAGE =
  "apiErrors.product.requestVariantValuesStale"

// Medusa matches option titles and values exactly; an update's `{}` removes
// every value the variant holds.
const valuesStale = (options: AxisOption[], given: Record<string, string>) => {
  if (!Object.keys(given).length) {
    return true
  }
  try {
    const normalized = normalizeVariantOptions(options, given)
    return Object.entries(given).some(([title, value]) => normalized[title] !== value)
  } catch {
    return true
  }
}

export const validateVariantCombinationsStepId =
  "pc-validate-variant-combinations"

/**
 * Checked again on confirm, against the live product: since this request was
 * filed the operator may have removed a value or added an axis, and another
 * request or the operator may have taken a variant's place or values. Medusa
 * refuses all of these only after the product update, so they are refused
 * before anything is written. Nothing the workflow writes before the variants
 * changes the product's options: attribute actions are applied after them.
 * Adds come before updates, the order the workflow writes them in.
 */
export const validateVariantCombinationsStep = createStep(
  validateVariantCombinationsStepId,
  async (
    input: {
      creates: Array<Record<string, unknown> & { product_id: string }>
      updates: Array<Record<string, unknown> & { id: string }>
      deletes: string[]
    },
    { container },
  ) => {
    const removed = new Set<unknown>(input.deletes)
    const optionUpdates = input.updates.filter((u) => u.options != null)

    const productOf = new Map<string, string>()
    if (optionUpdates.length) {
      const { data } = await container
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({
          entity: "variant",
          fields: ["id", "product_id"],
          filters: { id: optionUpdates.map((u) => u.id) },
        })
      for (const v of data as { id: string; product_id: string }[]) {
        productOf.set(v.id, v.product_id)
      }
    }

    const productIds = new Set([
      ...input.creates.map((c) => c.product_id),
      ...productOf.values(),
    ])
    for (const productId of productIds) {
      const state = await loadProductAxisState(container, productId)
      const adds = input.creates
        .filter((c) => c.product_id === productId)
        .map((c) => ({ title: c.title, options: c.options }))
      const updates = optionUpdates
        .filter((u) => productOf.get(u.id) === productId)
        .map((u) => ({ variant_id: u.id, options: u.options }))

      const given = [
        // An add filed with no values predates filing-time checks; Medusa
        // makes it as it did before.
        ...adds.flatMap((a) => {
          const map = asOptionMap(a.options)
          return map && Object.keys(map).length ? [map] : []
        }),
        ...updates.map((u) => asOptionMap(u.options) ?? {}),
      ]
      if (given.some((map) => valuesStale(state.options, map))) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          REQUEST_VARIANT_VALUES_STALE_MESSAGE,
        )
      }

      await refuseSecondPlaceholderVariant(
        container,
        productId,
        { removed, adds },
        state,
      )
      await refuseTakenCombinations(
        container,
        productId,
        { removed, held: [], candidates: [...adds, ...updates] },
        state,
      )
    }
    return new StepResponse(void 0)
  },
)
