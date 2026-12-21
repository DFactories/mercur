import { AdditionalData } from "@medusajs/framework/types"
import {
  createHook,
  createWorkflow,
  type Hook,
  type ReturnWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"
import {
  CreateProductChangeActionDTO,
  ProductChangeActionType,
  ProductChangeDTO,
} from "@mercurjs/types"

import {
  checkOfferedRemovalsStep,
  normalizeVariantOptionsStep,
  validateProductImagesStep,
  validateProductVariantsStep,
} from "../steps"
import {
  collapseProductChangeActions,
  type CollapsibleProductChangeAction,
  sameFieldValue,
} from "../utils/collapse-product-change-actions"
import { productEditLockKey } from "../utils/product-change-lock"
import { prepareProductEditWorkflow } from "./prepare-product-edit"
import { stageProductChangeWorkflow } from "./stage-product-change"

export type ProductEditVariantAddOperation = {
  type: "add"
  variant: Record<string, unknown>
}

export type ProductEditVariantUpdateOperation = {
  type: "update"
  variant_id: string
  fields: Record<string, unknown>
}

export type ProductEditVariantRemoveOperation = {
  type: "remove"
  variant_id: string
}

export type ProductEditVariantOperation =
  | ProductEditVariantAddOperation
  | ProductEditVariantUpdateOperation
  | ProductEditVariantRemoveOperation

export type ProductEditUpdateVariantsWorkflowInput = {
  product_id: string
  created_by?: string
  operations: ProductEditVariantOperation[]
} & AdditionalData

export type ProductEditUpdateVariantsWorkflowHooks = [
  Hook<"validate", { input: ProductEditUpdateVariantsWorkflowInput }, unknown>,
  Hook<
    "productChangeCreated",
    {
      product_change: ProductChangeDTO
      additional_data: Record<string, unknown> | undefined
    },
    unknown
  >,
]

export const productEditUpdateVariantsWorkflowId =
  "product-edit-update-variants"

const NON_EDITABLE_VARIANT_FIELDS = new Set(["manage_inventory"])

export const productEditUpdateVariantsWorkflow: ReturnWorkflow<
  ProductEditUpdateVariantsWorkflowInput,
  ProductChangeDTO,
  ProductEditUpdateVariantsWorkflowHooks
> = createWorkflow(
  productEditUpdateVariantsWorkflowId,
  function (input: ProductEditUpdateVariantsWorkflowInput) {
    const validate = createHook("validate", { input })

    const productLockKey = transform({ input }, ({ input }) =>
      productEditLockKey(input.product_id),
    )

    acquireLockStep({ key: productLockKey, timeout: 10, ttl: 60 }).config({
      name: "product-edit-acquire-lock",
    })

    const editMode = prepareProductEditWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        product_id: input.product_id,
        canceled_by: input.created_by,
        created_by: input.created_by,
      })),
    })

    // Every variant the edit names — updated or removed — is loaded from the
    // product in the URL, so one that lives elsewhere comes back missing.
    const variantIdsToLoad = transform({ input }, ({ input }) =>
      Array.from(
        new Set(
          (input.operations ?? [])
            .filter(
              (
                op,
              ): op is
                | ProductEditVariantUpdateOperation
                | ProductEditVariantRemoveOperation =>
                op.type === "update" || op.type === "remove",
            )
            .map((op) => op.variant_id),
        ),
      ),
    )

    const { data: currentVariants } = useQueryGraphStep({
      entity: "variant",
      fields: [
        "id",
        "title",
        "sku",
        "ean",
        "upc",
        "isbn",
        "barcode",
        "hs_code",
        "mid_code",
        "manage_inventory",
        "allow_backorder",
        "weight",
        "length",
        "height",
        "width",
        "origin_country",
        "material",
        "variant_rank",
        "thumbnail",
        "metadata",
        "options.value",
        "options.option.title",
      ],
      filters: transform(
        { input, variantIdsToLoad },
        ({ input, variantIdsToLoad }) => ({
          id: variantIdsToLoad,
          product_id: input.product_id,
        }),
      ),
    }).config({ name: "pc-load-variants-for-diff" })

    validateProductVariantsStep({
      variant_ids: variantIdsToLoad,
      variants: currentVariants,
    })

    const { data: currentProducts } = useQueryGraphStep({
      entity: "product",
      fields: ["images.id"],
      filters: transform({ input }, ({ input }) => ({ id: input.product_id })),
    }).config({ name: "pc-load-product-images" })

    validateProductImagesStep(
      transform({ input, currentProducts }, ({ input, currentProducts }) => ({
        image_ids: Array.from(
          new Set(
            (input.operations ?? []).flatMap((op) => {
              if (op.type !== "update") {
                return []
              }
              const delta = op.fields?.images as
                | { add?: string[]; remove?: string[] }
                | undefined
              return [...(delta?.add ?? []), ...(delta?.remove ?? [])]
            }),
          ),
        ),
        images:
          (currentProducts?.[0] as { images?: { id: string }[] } | undefined)
            ?.images ?? [],
      })),
    )

    checkOfferedRemovalsStep(
      transform({ input }, ({ input }) => ({
        variants: (input.operations ?? [])
          .filter(
            (op): op is ProductEditVariantRemoveOperation =>
              op.type === "remove",
          )
          .map((op) => ({
            variant_id: op.variant_id,
            requested_by: input.created_by,
          })),
        products: [],
      })),
    ).config({ name: "pc-check-offered-variant-removals" })

    const openActions = when(
      "pc-load-open-request-when",
      { editMode },
      ({ editMode }) => !!editMode.existing_change_id,
    ).then(() => {
      const { data } = useQueryGraphStep({
        entity: "product_change_action",
        fields: ["id", "product_id", "action", "details", "ordering", "created_at"],
        filters: transform({ editMode }, ({ editMode }) => ({
          product_change_id: editMode.existing_change_id as string,
        })),
      }).config({ name: "pc-load-open-request-for-diff" })
      return data
    })

    const operations = normalizeVariantOptionsStep({
      product_id: input.product_id,
      operations: input.operations,
      open_actions: transform({ openActions }, ({ openActions }) =>
        collapseProductChangeActions(
          (openActions ?? []) as CollapsibleProductChangeAction[],
        ),
      ),
      change_id: transform(
        { editMode },
        ({ editMode }) => editMode.existing_change_id ?? null,
      ),
    })

    const actions = transform(
      { input, operations, currentVariants, openActions },
      ({ input, operations, currentVariants, openActions }) => {
        const acts: Array<
          Omit<CreateProductChangeActionDTO, "product_change_id">
        > = []

        const currentVariantsById = new Map<
          string,
          Record<string, unknown>
        >()
        for (const v of (currentVariants ?? []) as Array<
          Record<string, unknown> & { id: string }
        >) {
          currentVariantsById.set(v.id, v)
        }

        // A variant field the store's open request already changes is
        // compared with the requested value, so a save that sets it back to
        // live is recorded and a save that resends the requested value is not.
        const requestedByVariant = new Map<string, Record<string, unknown>>()
        for (const action of collapseProductChangeActions(
          (openActions ?? []) as CollapsibleProductChangeAction[],
        )) {
          const variantId = action.details?.variant_id
          if (
            action.action === ProductChangeActionType.VARIANT_UPDATE &&
            typeof variantId === "string"
          ) {
            requestedByVariant.set(
              variantId,
              (action.details?.fields ?? {}) as Record<string, unknown>,
            )
          }
        }

        const toOptionsMap = (value: unknown): Record<string, string> => {
          const out: Record<string, string> = {}
          if (Array.isArray(value)) {
            for (const entry of value) {
              const title = (entry as { option?: { title?: string } })?.option
                ?.title
              if (title) {
                out[title] = String(
                  (entry as { value?: unknown })?.value ?? "",
                )
              }
            }
          } else if (value && typeof value === "object") {
            for (const [k, v] of Object.entries(
              value as Record<string, unknown>,
            )) {
              out[k] = String(v ?? "")
            }
          }
          return out
        }

        for (const op of (operations ?? []) as ProductEditVariantOperation[]) {
          switch (op.type) {
            case "add":
              acts.push({
                product_id: input.product_id,
                action: ProductChangeActionType.VARIANT_ADD,
                details: { variant: op.variant },
              })
              break
            case "update": {
              const current = currentVariantsById.get(op.variant_id) ?? {}
              const requested = requestedByVariant.get(op.variant_id) ?? {}
              const changedFields: Record<string, unknown> = {}
              const previousFields: Record<string, unknown> = {}
              for (const [field, proposedValue] of Object.entries(
                op.fields ?? {},
              )) {
                if (NON_EDITABLE_VARIANT_FIELDS.has(field)) continue

                if (field === "options") {
                  if (proposedValue === undefined) continue
                  const liveOptions = toOptionsMap(current.options)
                  const base =
                    "options" in requested
                      ? toOptionsMap(requested.options)
                      : liveOptions
                  if (sameFieldValue(base, toOptionsMap(proposedValue))) continue
                  changedFields.options = proposedValue
                  previousFields.options = liveOptions
                  continue
                }

                // A delta, netted against the request's own by collapse; an
                // empty one changes nothing.
                if (field === "images") {
                  const delta = proposedValue as
                    | { add?: string[]; remove?: string[] }
                    | undefined
                  if (delta?.add?.length || delta?.remove?.length) {
                    changedFields.images = delta
                  }
                  continue
                }

                const base = field in requested ? requested[field] : current[field]
                if (sameFieldValue(base, proposedValue)) continue

                changedFields[field] = proposedValue
                previousFields[field] = current[field] ?? null
              }

              if (!Object.keys(changedFields).length) break

              acts.push({
                product_id: input.product_id,
                action: ProductChangeActionType.VARIANT_UPDATE,
                details: {
                  variant_id: op.variant_id,
                  fields: changedFields,
                  previous_fields: previousFields,
                },
              })
              break
            }
            case "remove":
              acts.push({
                product_id: input.product_id,
                action: ProductChangeActionType.VARIANT_REMOVE,
                details: { variant_id: op.variant_id },
              })
              break
          }
        }

        return acts
      },
    )

    const change = stageProductChangeWorkflow.runAsStep({
      input: transform(
        { input, actions, editMode },
        ({ input, actions, editMode }) => ({
          product_id: input.product_id,
          created_by: input.created_by,
          actions,
          auto_confirm: editMode.direct,
          existing_change_id: editMode.existing_change_id,
        }),
      ),
    })

    releaseLockStep({ key: productLockKey }).config({
      name: "product-edit-release-lock",
    })

    const productChangeCreated = createHook("productChangeCreated", {
      product_change: change,
      additional_data: input.additional_data,
    })

    return new WorkflowResponse(change, {
      hooks: [validate, productChangeCreated],
    })
  },
)
