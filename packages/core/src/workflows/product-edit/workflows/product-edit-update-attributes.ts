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
  AttributeType,
  CreateProductChangeActionDTO,
  ProductAttributeBatchAdd,
  ProductAttributeBatchUpdate,
  ProductAttributeDTO,
  ProductAttributeValueSnapshot,
  ProductChangeActionType,
  ProductChangeDTO,
} from "@mercurjs/types"

import { categoryIdsWithAncestors } from "../../../api/utils/filter-attributes-by-category-link"
import {
  SCALAR_VALUE_TYPES,
  validateProductAttributesCategoryStep,
  validateProductAttributesNotInternalStep,
  validateProductAttributeValuesStep,
  validateVariantAxesDetachableStep,
} from "../../product-attribute/steps"
import { validateProductAttributeBatchRefsWorkflow } from "../../product-attribute/workflows/validate-product-attribute-batch-refs"
import {
  attributeEditChangesNothing,
  CollapsibleProductChangeAction,
} from "../utils/collapse-product-change-actions"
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
  AttributeType.DATE,
  AttributeType.TOGGLE,
]

/**
 * `text` / `unit` / `date` / `toggle` selections are stored as a linked value row whose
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
    const validate = createHook("validate", { input })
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

    const { data: touchedAttributes } = useQueryGraphStep({
      entity: "product_attribute",
      fields: [
        "id",
        "name",
        "type",
        "validation",
        "is_internal",
        "categories.id",
      ],
      filters: transform({ input }, ({ input }) => ({
        id: [
          ...(input.add ?? []).flatMap((ref) => ("id" in ref ? [ref.id] : [])),
          ...(input.update ?? []).map((ref) => ref.id),
          ...(input.remove ?? []),
        ],
      })),
    }).config({ name: "load-touched-attributes-for-validation" })

    validateProductAttributesNotInternalStep(
      transform({ touchedAttributes }, ({ touchedAttributes }) =>
        (touchedAttributes as ProductAttributeDTO[]).map((a) => ({
          id: a.id,
          name: a.name,
          is_internal: a.is_internal,
        })),
      ),
    )

    validateProductAttributeValuesStep(
      transform(
        { input, touchedAttributes },
        ({ input, touchedAttributes }) => {
          const attrsById = new Map(
            (touchedAttributes as ProductAttributeDTO[]).map((a) => [a.id, a]),
          )
          const refs = [...(input.add ?? []), ...(input.update ?? [])]
          return refs.flatMap((ref) => {
            if (ref.value === undefined) {
              return []
            }
            if (!("id" in ref)) {
              return ref.type && SCALAR_VALUE_TYPES.includes(ref.type)
                ? [{ name: ref.title, type: ref.type, value: ref.value }]
                : []
            }
            const attr = attrsById.get(ref.id)
            return attr && SCALAR_VALUE_TYPES.includes(attr.type)
              ? [
                  {
                    name: attr.name,
                    type: attr.type,
                    validation: attr.validation,
                    value: ref.value,
                  },
                ]
              : []
          })
        },
      ),
    )

    const { data: currentProducts } = useQueryGraphStep({
      entity: "product",
      fields: [
        "id",
        "categories.id",
        "categories.mpath",
        "product_attribute_values.id",
        "product_attribute_values.name",
        "product_attribute_values.attribute.id",
        "product_attribute_values.attribute.type",
        "scoped_attributes.id",
      ],
      filters: transform({ input }, ({ input }) => ({ id: input.product_id })),
    }).config({ name: "load-current-attributes-for-diff" })

    validateProductAttributesCategoryStep(
      transform(
        { input, touchedAttributes, currentProducts },
        ({ input, touchedAttributes, currentProducts }) => {
          const product = currentProducts?.[0]
          const linkedAttributeIds = new Set(
            ((product?.product_attribute_values ?? []) as LinkedValue[]).map(
              (value) => value?.attribute?.id,
            ),
          )
          const newAttributeIds = new Set(
            [
              ...(input.add ?? []).flatMap((ref) =>
                "id" in ref ? [ref.id] : [],
              ),
              ...(input.update ?? []).map((ref) => ref.id),
            ].filter((id) => !linkedAttributeIds.has(id)),
          )
          return {
            // An attribute linked to a parent category fits everything below it, as
            // in the list the form offers (`categoryIdsWithAncestors`).
            product_category_ids: [
              ...categoryIdsWithAncestors(
                (product?.categories ?? []).map((c) => c.id),
                product?.categories ?? [],
              ),
            ],
            attributes: (touchedAttributes as ProductAttributeDTO[])
              .filter((a) => newAttributeIds.has(a.id))
              .map((a) => ({
                id: a.id,
                name: a.name,
                category_ids: (a.categories ?? []).map((c) => c.id),
              })),
          }
        },
      ),
    )

    const openActions = when(
      "load-open-request-when",
      { editMode },
      ({ editMode }) => !!editMode.existing_change_id,
    ).then(() => {
      const { data } = useQueryGraphStep({
        entity: "product_change_action",
        fields: ["id", "details"],
        filters: transform({ editMode }, ({ editMode }) => ({
          product_change_id: editMode.existing_change_id as string,
        })),
      }).config({ name: "load-open-request-for-diff" })
      return data
    })

    const actions = transform(
      { input, currentProducts, openActions },
      ({ input, currentProducts, openActions }) => {
        const linked = (
          (currentProducts?.[0]?.product_attribute_values ?? []) as LinkedValue[]
        ).filter((value) => value?.attribute?.id)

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

        // A product's own attribute is held even before it has a value.
        for (const { id } of (currentProducts?.[0]?.scoped_attributes ??
          []) as { id: string }[]) {
          if (!snapshots.has(id)) {
            snapshots.set(id, { attribute_id: id, value_ids: [], value: null })
          }
        }

        const previousOf = (
          attributeId: string | null,
        ): ProductAttributeValueSnapshot | null =>
          attributeId ? (snapshots.get(attributeId) ?? null) : null

        // An edit that changes nothing is not recorded, unless the store's open
        // request touches that attribute: there it takes the change back.
        const requested = new Set(
          ((openActions ?? []) as CollapsibleProductChangeAction[]).map(
            ({ details }) => details?.attribute_id,
          ),
        )
        const unchanged = new Set<string>()

        const acts: Array<
          Omit<CreateProductChangeActionDTO, "product_change_id">
        > = []
        const record = (
          action: ProductChangeActionType,
          attributeId: string | null,
          details: Record<string, unknown>,
        ) => {
          if (
            attributeId &&
            !requested.has(attributeId) &&
            attributeEditChangesNothing(action, details)
          ) {
            unchanged.add(attributeId)
            return
          }
          acts.push({ product_id: input.product_id, action, details })
        }

        for (const attribute of input.add ?? []) {
          const attribute_id = "id" in attribute ? attribute.id : null
          record(ProductChangeActionType.ATTRIBUTE_ADD, attribute_id, {
            attribute,
            attribute_id,
            previous_value: previousOf(attribute_id),
          })
        }

        for (const attribute_id of input.remove ?? []) {
          // Removed and added back with the value it has: nothing to remove.
          if (unchanged.has(attribute_id)) continue

          record(ProductChangeActionType.ATTRIBUTE_REMOVE, attribute_id, {
            attribute_id,
            previous_value: previousOf(attribute_id),
          })
        }

        for (const update of input.update ?? []) {
          record(ProductChangeActionType.ATTRIBUTE_UPDATE, update.id, {
            update,
            attribute_id: update.id,
            value: update.value,
            previous_value: previousOf(update.id),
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
