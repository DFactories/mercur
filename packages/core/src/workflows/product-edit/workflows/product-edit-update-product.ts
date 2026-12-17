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

import { validateProductImagesStep } from "../steps"
import {
  collapseProductChangeActions,
  type CollapsibleProductChangeAction,
  sameFieldValue,
} from "../utils/collapse-product-change-actions"
import { productEditLockKey } from "../utils/product-change-lock"
import {
  type ProductLinkIntent,
  productLinkUpdate,
} from "../utils/product-link-update"
import { prepareProductEditWorkflow } from "./prepare-product-edit"
import { stageProductChangeWorkflow } from "./stage-product-change"

export type ProductEditUpdateProductWorkflowInput = {
  product_id: string
  created_by?: string
  update?: Record<string, unknown>
  /**
   * A category or collection link to add or take out, in place of `update`.
   * Its value is worked out under the product's lock, from the live product
   * and the store's open request as they are then.
   */
  link?: ProductLinkIntent
} & AdditionalData

export type ProductEditUpdateProductWorkflowHooks = [
  Hook<"validate", { input: ProductEditUpdateProductWorkflowInput }, unknown>,
  Hook<
    "productChangeCreated",
    {
      product_change: ProductChangeDTO
      additional_data: Record<string, unknown> | undefined
    },
    unknown
  >,
]

const DIFFABLE_FIELDS = [
  "title",
  "subtitle",
  "handle",
  "description",
  "discountable",
  "is_giftcard",
  "thumbnail",
  "images",
  "material",
  "weight",
  "length",
  "height",
  "width",
  "hs_code",
  "mid_code",
  "origin_country",
  "type_id",
  "collection_id",
  "categories",
  "tags",
  "sales_channels",
  "metadata",
] as const

export const productEditUpdateProductWorkflowId = "product-edit-update-product"

export const productEditUpdateProductWorkflow: ReturnWorkflow<
  ProductEditUpdateProductWorkflowInput,
  ProductChangeDTO,
  ProductEditUpdateProductWorkflowHooks
> = createWorkflow(
  productEditUpdateProductWorkflowId,
  function (input: ProductEditUpdateProductWorkflowInput) {
<<<<<<< HEAD
    const validate = createHook("validate", { input })
=======
    const productLockKey = transform({ input }, ({ input }) =>
      productEditLockKey(input.product_id),
    )

    acquireLockStep({ key: productLockKey, timeout: 10, ttl: 60 }).config({
      name: "product-edit-acquire-lock",
    })
>>>>>>> origin/dfactories/2.3.1

    const editMode = prepareProductEditWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        product_id: input.product_id,
        canceled_by: input.created_by,
        created_by: input.created_by,
      })),
    })

    const { data: currentProducts } = useQueryGraphStep({
      entity: "product",
      fields: [
        "id",
        "title",
        "subtitle",
        "handle",
        "description",
        "status",
        "discountable",
        "is_giftcard",
        "thumbnail",
        "material",
        "weight",
        "length",
        "height",
        "width",
        "hs_code",
        "mid_code",
        "origin_country",
        "type_id",
        "collection_id",
        "metadata",
        "images.url",
        "categories.id",
        "tags.id",
        "sales_channels.id",
      ],
      filters: transform({ input }, ({ input }) => ({ id: input.product_id })),
    }).config({ name: "load-current-product-for-diff" })

    const { data: productImages } = useQueryGraphStep({
      entity: "product",
      fields: ["images.id"],
      filters: transform({ input }, ({ input }) => ({ id: input.product_id })),
    }).config({ name: "pc-load-product-images" })

    validateProductImagesStep(
      transform({ input, productImages }, ({ input, productImages }) => ({
        image_ids: ((input.update?.images ?? []) as { id?: string }[]).flatMap(
          ({ id }) => (id ? [id] : []),
        ),
        images: (productImages?.[0] as { images?: { id: string }[] } | undefined)
          ?.images ?? [],
      })),
    )

    const openActions = when(
      "load-open-request-when",
      { editMode },
      ({ editMode }) => !!editMode.existing_change_id,
    ).then(() => {
      const { data } = useQueryGraphStep({
        entity: "product_change_action",
        fields: ["id", "product_id", "action", "details", "ordering", "created_at"],
        filters: transform({ editMode }, ({ editMode }) => ({
          product_change_id: editMode.existing_change_id as string,
        })),
      }).config({ name: "load-open-request-for-diff" })
      return data
    })

    const actions = transform(
      { input, currentProducts, openActions },
      ({ input, currentProducts, openActions }) => {
        const current = (currentProducts?.[0] ?? {}) as Record<string, unknown>

        // A field the store's open request already changes is compared with
        // the requested value, so a save that sets it back to live is recorded
        // and a save that resends the requested value is not.
        const requested = new Map<string, unknown>()
        for (const action of collapseProductChangeActions(
          (openActions ?? []) as CollapsibleProductChangeAction[],
        )) {
          const field = action.details?.field
          if (
            action.action === ProductChangeActionType.UPDATE &&
            typeof field === "string"
          ) {
            requested.set(field, action.details?.value)
          }
        }
        const proposed = input.link
          ? productLinkUpdate(input.link, current, requested)
          : input.update ?? {}

        const acts: Array<
          Omit<CreateProductChangeActionDTO, "product_change_id">
        > = []

        if (proposed.status !== undefined) {
          if (!sameFieldValue(current.status, proposed.status)) {
            acts.push({
              product_id: input.product_id,
              action: ProductChangeActionType.STATUS_CHANGE,
              details: {
                status: proposed.status,
                previous_status: current.status,
              },
            })
          }
        }

        for (const field of DIFFABLE_FIELDS) {
          if (!(field in proposed)) continue
          const proposedValue = (proposed as Record<string, unknown>)[field]
          const currentValue = current[field]
          const base = requested.has(field) ? requested.get(field) : currentValue
          if (sameFieldValue(base, proposedValue)) continue

          acts.push({
            product_id: input.product_id,
            action: ProductChangeActionType.UPDATE,
            details: {
              field,
              value: proposedValue,
              previous_value: currentValue,
            },
          })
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
