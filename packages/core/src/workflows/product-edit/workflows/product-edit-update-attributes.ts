import { AdditionalData } from "@medusajs/framework/types"
import {
  createHook,
  createWorkflow,
  type Hook,
  type ReturnWorkflow,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"
import {
  AttributeType,
  CreateProductChangeActionDTO,
  ProductAttributeBatchAdd,
  ProductAttributeBatchUpdate,
  ProductChangeActionType,
  ProductChangeDTO,
} from "@mercurjs/types"

import { validateVariantAxesDetachableStep } from "../../product-attribute/steps"
import { validateProductAttributeBatchRefsWorkflow } from "../../product-attribute/workflows/validate-product-attribute-batch-refs"
import { productEditLockKey } from "../utils/product-change-lock"
import { prepareProductEditWorkflow } from "./prepare-product-edit"
import { stageProductChangeWorkflow } from "./stage-product-change"

export type ProductEditUpdateAttributesWorkflowInput = {
  product_id: string
  created_by?: string
  add?: ProductAttributeBatchAdd[]
  remove?: string[]
  update?: ProductAttributeBatchUpdate[]
} & AdditionalData

export type ProductEditUpdateAttributesWorkflowHooks = [
  Hook<
    "productChangeCreated",
    {
      product_change: ProductChangeDTO
      additional_data: Record<string, unknown> | undefined
    },
    unknown
  >,
]

export const productEditUpdateAttributesWorkflowId =
  "product-edit-update-attributes"

export const productEditUpdateAttributesWorkflow: ReturnWorkflow<
  ProductEditUpdateAttributesWorkflowInput,
  ProductChangeDTO,
  ProductEditUpdateAttributesWorkflowHooks
> = createWorkflow(
  productEditUpdateAttributesWorkflowId,
  function (input: ProductEditUpdateAttributesWorkflowInput) {
    const productLockKey = transform({ input }, ({ input }) =>
      productEditLockKey(input.product_id),
    )

    acquireLockStep({ key: productLockKey, timeout: 10, ttl: 60 }).config({
      name: "product-edit-acquire-lock",
    })

    // Refused here rather than at confirm, where it would hold up every other
    // edit waiting in the same request.
    validateProductAttributeBatchRefsWorkflow.runAsStep({
      input: {
        product_id: input.product_id,
        add: input.add,
        update: input.update,
      },
    })

    const editMode = prepareProductEditWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        product_id: input.product_id,
        canceled_by: input.created_by,
        created_by: input.created_by,
      })),
    })

    const removedIds = transform({ input }, ({ input }) => {
      const readded = new Set(
        (input.add ?? [])
          .map((a) => ("id" in a ? a.id : undefined))
          .filter((id): id is string => !!id),
      )
      return (input.remove ?? []).filter((id) => !readded.has(id))
    })

    const { data: removedAttributes } = useQueryGraphStep({
      entity: "product_attribute",
      fields: ["id", "type", "is_variant_axis", "product_option_id"],
      filters: { id: removedIds },
    }).config({ name: "pc-load-removed-attributes" })

    validateVariantAxesDetachableStep(
      transform(
        { input, removedAttributes },
        ({ input, removedAttributes }) => ({
          product_id: input.product_id,
          product_option_ids: (
            (removedAttributes ?? []) as {
              type: AttributeType
              is_variant_axis: boolean
              product_option_id: string | null
            }[]
          )
            .filter(
              (a) =>
                a.type === AttributeType.MULTI_SELECT &&
                a.is_variant_axis &&
                !!a.product_option_id,
            )
            .map((a) => a.product_option_id as string),
        }),
      ),
    )

    const { data: heldProducts } = useQueryGraphStep({
      entity: "product",
      fields: [
        "product_attribute_values.attribute.id",
        "scoped_attributes.id",
      ],
      filters: { id: input.product_id },
    }).config({ name: "pc-load-held-attributes" })

    const held = transform({ heldProducts }, ({ heldProducts }) => {
      const product = heldProducts?.[0] as
        | {
            // A link to a deleted value row reads back as undefined.
            product_attribute_values?: (
              | { attribute?: { id: string } }
              | undefined
            )[]
            scoped_attributes?: { id: string }[]
          }
        | undefined
      const values = product?.product_attribute_values ?? []
      const scoped = product?.scoped_attributes ?? []
      return [
        ...values.map((v) => v?.attribute?.id),
        ...scoped.map((a) => a.id),
      ]
    })

    const actions = transform({ input, held }, ({ input, held }) => {
      const acts: Array<
        Omit<CreateProductChangeActionDTO, "product_change_id">
      > = []

      for (const attribute of input.add ?? []) {
        acts.push({
          product_id: input.product_id,
          action: ProductChangeActionType.ATTRIBUTE_ADD,
          details: { attribute },
        })
      }

      for (const attribute_id of input.remove ?? []) {
        // Removing something the product does not hold changes nothing.
        if (!held.includes(attribute_id)) continue

        acts.push({
          product_id: input.product_id,
          action: ProductChangeActionType.ATTRIBUTE_REMOVE,
          details: { attribute_id },
        })
      }

      for (const update of input.update ?? []) {
        acts.push({
          product_id: input.product_id,
          action: ProductChangeActionType.ATTRIBUTE_UPDATE,
          details: { update },
        })
      }

      return acts
    })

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
      hooks: [productChangeCreated],
    })
  },
)
