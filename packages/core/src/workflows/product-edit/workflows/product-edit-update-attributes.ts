import { AdditionalData } from "@medusajs/framework/types"
import { deepEqualObj } from "@medusajs/framework/utils"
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
  ProductAttributeValueSnapshot,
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
  Hook<"validate", { input: ProductEditUpdateAttributesWorkflowInput }, unknown>,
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

type LinkedValue = {
  id: string
  name?: string
  attribute?: { id?: string; type?: AttributeType }
}

const SCALAR_TYPES = [
  AttributeType.TEXT,
  AttributeType.UNIT,
  AttributeType.TOGGLE,
]

/**
 * `text` / `unit` / `toggle` selections are stored as a linked value row whose
 * `name` carries the scalar, so the scalar is read back off the link.
 */
const readScalar = (
  type: AttributeType | undefined,
  name: string | undefined,
): string | number | boolean | null => {
  if (!type || !SCALAR_TYPES.includes(type) || name === undefined) {
    return null
  }
  if (type === AttributeType.TOGGLE) {
    return name === "true"
  }
  return name
}

export const productEditUpdateAttributesWorkflow: ReturnWorkflow<
  ProductEditUpdateAttributesWorkflowInput,
  ProductChangeDTO,
  ProductEditUpdateAttributesWorkflowHooks
> = createWorkflow(
  productEditUpdateAttributesWorkflowId,
  function (input: ProductEditUpdateAttributesWorkflowInput) {
<<<<<<< HEAD
    const validate = createHook("validate", { input })
=======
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
>>>>>>> origin/dfactories/2.3.1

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

<<<<<<< HEAD
    const { data: currentProducts } = useQueryGraphStep({
      entity: "product",
      fields: [
        "id",
        "product_attribute_values.id",
        "product_attribute_values.name",
        "product_attribute_values.attribute.id",
        "product_attribute_values.attribute.type",
      ],
      filters: transform({ input }, ({ input }) => ({ id: input.product_id })),
    }).config({ name: "load-current-attributes-for-diff" })
=======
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
>>>>>>> origin/dfactories/2.3.1

    const actions = transform(
      { input, currentProducts },
      ({ input, currentProducts }) => {
        const linked = (
          (currentProducts?.[0]?.product_attribute_values ?? []) as LinkedValue[]
        ).filter((value) => value?.attribute?.id)

<<<<<<< HEAD
        const snapshots = new Map<string, ProductAttributeValueSnapshot>()
        for (const value of linked) {
          const attributeId = value.attribute!.id!
          const snapshot = snapshots.get(attributeId) ?? {
            attribute_id: attributeId,
            value_ids: [],
            value: null,
          }
          snapshot.value_ids.push(value.id)
          const scalar = readScalar(value.attribute!.type, value.name)
          if (scalar !== null) {
            snapshot.value = scalar
          }
          snapshots.set(attributeId, snapshot)
        }
        for (const snapshot of snapshots.values()) {
          snapshot.value_ids.sort()
        }
=======
      for (const attribute_id of input.remove ?? []) {
        // Removing something the product does not hold changes nothing.
        if (!held.includes(attribute_id)) continue

        acts.push({
          product_id: input.product_id,
          action: ProductChangeActionType.ATTRIBUTE_REMOVE,
          details: { attribute_id },
        })
      }
>>>>>>> origin/dfactories/2.3.1

        const previousOf = (
          attributeId: string | null,
        ): ProductAttributeValueSnapshot | null =>
          attributeId ? (snapshots.get(attributeId) ?? null) : null

        const acts: Array<
          Omit<CreateProductChangeActionDTO, "product_change_id">
        > = []

        for (const attribute of input.add ?? []) {
          const attributeId = "id" in attribute ? attribute.id : null
          const previous = previousOf(attributeId)

          // An add whose selection the product already holds changes nothing.
          if (previous && "id" in attribute) {
            const proposedIds = [...(attribute.value_ids ?? [])].sort()
            const sameIds =
              proposedIds.length > 0 &&
              deepEqualObj(proposedIds, previous.value_ids)
            const sameScalar =
              attribute.value !== undefined &&
              deepEqualObj(attribute.value, previous.value)
            if (sameIds || sameScalar) continue
          }

          acts.push({
            product_id: input.product_id,
            action: ProductChangeActionType.ATTRIBUTE_ADD,
            details: {
              attribute,
              attribute_id: attributeId,
              previous_value: previous,
            },
          })
        }

        for (const attribute_id of input.remove ?? []) {
          const previous = previousOf(attribute_id)
          // Removing something the product does not hold changes nothing.
          if (!previous) continue

          acts.push({
            product_id: input.product_id,
            action: ProductChangeActionType.ATTRIBUTE_REMOVE,
            details: { attribute_id, previous_value: previous },
          })
        }

        for (const update of input.update ?? []) {
          const previous = previousOf(update.id)
          const currentIds = new Set(previous?.value_ids ?? [])

          const addsNothing = (update.add ?? []).every(
            (entry) => typeof entry === "string" && currentIds.has(entry),
          )
          const removesNothing = (update.remove ?? []).every(
            (entry) => !currentIds.has(entry),
          )
          const scalarUnchanged =
            update.value === undefined ||
            deepEqualObj(update.value, previous?.value ?? null)
          const selectionUnchanged =
            update.value_ids === undefined ||
            deepEqualObj([...update.value_ids].sort(), previous?.value_ids ?? [])

          if (
            addsNothing &&
            removesNothing &&
            scalarUnchanged &&
            selectionUnchanged &&
            update.title === undefined
          ) {
            continue
          }

          acts.push({
            product_id: input.product_id,
            action: ProductChangeActionType.ATTRIBUTE_UPDATE,
            details: {
              update,
              attribute_id: update.id,
              value: update.value,
              previous_value: previous,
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
