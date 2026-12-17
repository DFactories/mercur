import { Modules } from "@medusajs/framework/utils"
import {
  AdditionalData,
  LinkDefinition,
  ProductTypes,
} from "@medusajs/framework/types"
import {
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  createRemoteLinkStep,
  dismissRemoteLinkStep,
  emitEventStep,
  updateProductOptionValuesOnProductStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"
import {
  AttributeScope,
  AttributeType,
  CreateProductAttributeValueDTO,
  MercurModules,
  ProductAttributeBatchUpdate,
  ProductAttributeDTO,
} from "@mercurjs/types"

import {
  ProductAttributeValueWorkflowEvents,
  ProductAttributeWorkflowEvents,
} from "../events"
import {
  createProductAttributeValuesStep,
<<<<<<< HEAD
  renameScopedAttributesStep,
  type ScopedAxisValuesPlan,
  syncScopedAxisValuesStep,
  updateProductAttributeValuesStep,
  validateProductAttributeValueRefsStep,
=======
  detachProductOptionValuesFromProductStep,
  SCALAR_VALUE_TYPES,
  updateProductAttributeValuesStep,
  validateProductAttributesScopeStep,
  validateProductAttributeValueRefsStep,
  validateProductAttributeValuesStep,
>>>>>>> origin/upstream/2.5.0-pin
} from "../steps"

export type UpdateProductAttributesOnProductWorkflowInput = {
  product_id: string
  update: ProductAttributeBatchUpdate[]
} & AdditionalData

export const updateProductAttributesOnProductWorkflowId =
  "update-product-attributes-on-product"

const isAxis = (attr?: ProductAttributeDTO) =>
  attr?.type === AttributeType.MULTI_SELECT &&
  !!attr?.is_variant_axis &&
  !!attr?.product_option_id

export const updateProductAttributesOnProductWorkflow = createWorkflow(
  updateProductAttributesOnProductWorkflowId,
  function (input: UpdateProductAttributesOnProductWorkflowInput) {
    const attributesQuery = useQueryGraphStep({
      entity: "product_attribute",
      filters: {
        id: transform({ input }, ({ input }) =>
          input.update.map((r) => r.id),
        ),
      },
      fields: [
        "id",
        "name",
        "type",
        "scope",
        "is_variant_axis",
        "product_id",
        "product_option_id",
        "validation",
        "values.id",
        "values.name",
        "values.product_option_value_id",
      ],
    }).config({ name: "upd-pa-attributes" })

<<<<<<< HEAD
    validateProductAttributeValueRefsStep(
=======
    validateProductAttributesScopeStep(
      transform({ attributesQuery }, ({ attributesQuery }) => {
        const attributes = (attributesQuery.data ?? []) as ProductAttributeDTO[]
        return {
          expected: AttributeScope.PRODUCT,
          requested_ids: attributes.map((a) => a.id),
          attributes: attributes.map((a) => ({
            id: a.id,
            name: a.name,
            scope: a.scope,
          })),
        }
      }),
    )

    validateProductAttributeValuesStep(
>>>>>>> origin/upstream/2.5.0-pin
      transform({ input, attributesQuery }, ({ input, attributesQuery }) => {
        const attrsById = new Map(
          ((attributesQuery.data ?? []) as ProductAttributeDTO[]).map((a) => [
            a.id,
            a,
          ]),
        )
        return input.update.flatMap((ref) => {
          const attr = attrsById.get(ref.id)
<<<<<<< HEAD
          return attr
            ? [
                {
                  product_id: input.product_id,
                  attribute: {
                    id: attr.id,
                    name: attr.name,
                    type: attr.type,
                    product_id: attr.product_id,
                    value_ids: (attr.values ?? []).map((v) => v.id),
                  },
                  value_ids: (ref.add ?? []).filter(
                    (a): a is string => typeof a === "string",
                  ),
                },
              ]
            : []
=======
          if (
            ref.value === undefined ||
            !attr ||
            !SCALAR_VALUE_TYPES.includes(attr.type)
          ) {
            return []
          }
          return [
            {
              name: attr.name,
              type: attr.type,
              validation: attr.validation,
              value: ref.value,
            },
          ]
>>>>>>> origin/upstream/2.5.0-pin
        })
      }),
    )

    const productQuery = useQueryGraphStep({
      entity: "product",
      filters: { id: input.product_id },
      fields: [
        "product_attribute_values.id",
        "product_attribute_values.attribute.id",
      ],
      options: { isList: false },
    }).config({ name: "upd-pa-product" })

    // `value_ids` is replace-the-set sugar: it resolves against the values the
    // product currently holds into the same add / remove delta the plans below
    // already apply.
    const resolvedUpdate = transform(
      { input, productQuery },
      ({ input, productQuery }) => {
        const linkedByAttr = new Map<string, string[]>()
        // A link to a deleted value row reads back as undefined.
        for (const v of (productQuery.data?.product_attribute_values ?? []) as (
          | { id: string; attribute?: { id: string } }
          | undefined
        )[]) {
          if (!v?.attribute) {
            continue
          }
          const list = linkedByAttr.get(v.attribute.id) ?? []
          list.push(v.id)
          linkedByAttr.set(v.attribute.id, list)
        }

        return input.update.map((ref) => {
          if (!ref.value_ids) {
            return ref
          }
          const { value_ids, ...rest } = ref
          const next = new Set(value_ids)
          const current = linkedByAttr.get(ref.id) ?? []
          return {
            ...rest,
            add: value_ids.filter((id) => !current.includes(id)),
            remove: current.filter((id) => !next.has(id)),
          }
        })
      },
    )

    validateProductAttributeValueRefsStep(
      transform(
        { input, attributesQuery, resolvedUpdate },
        ({ input, attributesQuery, resolvedUpdate }) => {
          const attrsById = new Map(
            ((attributesQuery.data ?? []) as ProductAttributeDTO[]).map(
              (a) => [a.id, a],
            ),
          )
          return resolvedUpdate.flatMap((ref) => {
            const attr = attrsById.get(ref.id)
            return attr
              ? [
                  {
                    product_id: input.product_id,
                    attribute: {
                      id: attr.id,
                      name: attr.name,
                      type: attr.type,
                      product_id: attr.product_id,
                      value_ids: (attr.values ?? []).map((v) => v.id),
                    },
                    value_ids: (ref.add ?? []).filter(
                      (a): a is string => typeof a === "string",
                    ),
                  },
                ]
              : []
          })
        },
      ),
    )

    // The formatter reads the selected axis subset from the pivot (native
    // options populate is broken on 2.16), so the product_attribute_value_link
    // pivot must be kept in sync with the option value subset.
    const subsetPlan = transform(
      { input, attributesQuery, resolvedUpdate },
      ({ input, attributesQuery, resolvedUpdate }) => {
        const product_id = input.product_id
        const attrsById = new Map(
          ((attributesQuery.data ?? []) as ProductAttributeDTO[]).map((a) => [
            a.id,
            a,
          ]),
        )
        const updates: ProductTypes.ProductOptionProductValueUpdate[] = []
        const addLinks: LinkDefinition[] = []
        const dismissLinks: LinkDefinition[] = []
        for (const ref of resolvedUpdate) {
          const attr = attrsById.get(ref.id)
          if (!attr) {
            continue
          }
          const sharedAxis = isAxis(attr) && !attr.product_id
          const nonAxisSelect =
            !isAxis(attr) &&
            (attr.type === AttributeType.MULTI_SELECT ||
              attr.type === AttributeType.SINGLE_SELECT)
          if (!sharedAxis && !nonAxisSelect) {
            continue
          }
          const addValueIds = (ref.add ?? []).filter(
            (a): a is string => typeof a === "string",
          )
          const removeValueIds = (ref.remove ?? []).filter(
            (id): id is string => typeof id === "string",
          )
          if (sharedAxis) {
            const optvalByValueId = new Map(
              (attr.values ?? []).map((v) => [v.id, v.product_option_value_id]),
            )
            const add = addValueIds
              .map((vid) => optvalByValueId.get(vid))
              .filter((id): id is string => !!id)
            const remove = removeValueIds
              .map((vid) => optvalByValueId.get(vid))
              .filter((id): id is string => !!id)
            if (add.length || remove.length) {
              updates.push({
                product_id,
                product_option_id: attr.product_option_id as string,
                add,
                remove,
              })
            }
          }
          for (const vid of addValueIds) {
            addLinks.push({
              [Modules.PRODUCT]: { product_id },
              [MercurModules.PRODUCT_ATTRIBUTE]: {
                product_attribute_value_id: vid,
              },
            })
          }
          for (const vid of removeValueIds) {
            dismissLinks.push({
              [Modules.PRODUCT]: { product_id },
              [MercurModules.PRODUCT_ATTRIBUTE]: {
                product_attribute_value_id: vid,
              },
            })
          }
        }
        return { updates, addLinks, dismissLinks }
      },
    )

    when(
      { subsetPlan },
      ({ subsetPlan }) => subsetPlan.updates.length > 0,
    ).then(() => updateProductOptionValuesOnProductStep(subsetPlan.updates))

    // The link steps stay out of when(): before Medusa 2.22.7 a step renamed there rolls back
    // with no input (medusajs/medusa#17162), so a failed save kept its link changes. An empty
    // list is a no-op.
    dismissRemoteLinkStep(subsetPlan.dismissLinks).config({
      name: "upd-pa-axis-dismiss-links",
    })

    createRemoteLinkStep(subsetPlan.addLinks).config({
      name: "upd-pa-axis-add-links",
    })

    const swapPlan = transform(
      { input, attributesQuery, productQuery, resolvedUpdate },
      ({ input, attributesQuery, productQuery, resolvedUpdate }) => {
        const product_id = input.product_id
        const attrsById = new Map(
          ((attributesQuery.data ?? []) as ProductAttributeDTO[]).map((a) => [
            a.id,
            a,
          ]),
        )
        const linkedByAttr = new Map<string, string[]>()
        // A link to a deleted value row reads back as undefined.
        for (const v of (productQuery.data?.product_attribute_values ?? []) as (
          | { id: string; attribute?: { id: string } }
          | undefined
        )[]) {
          if (!v?.attribute) {
            continue
          }
          const list = linkedByAttr.get(v.attribute.id) ?? []
          list.push(v.id)
          linkedByAttr.set(v.attribute.id, list)
        }

        const newValueRows: (CreateProductAttributeValueDTO & {
          attribute_id: string
        })[] = []
        const updateValueRows: { id: string; name: string }[] = []
        const toggleLinks: LinkDefinition[] = []
        const dismissLinks: LinkDefinition[] = []

        for (const ref of resolvedUpdate) {
          if (ref.value === undefined) {
            continue
          }
          const attr = attrsById.get(ref.id)
          if (!attr) {
            continue
          }
          if (SCALAR_VALUE_TYPES.includes(attr.type)) {
            const linkedValueIds = linkedByAttr.get(ref.id) ?? []
            if (linkedValueIds.length > 0) {
              for (const vid of linkedValueIds) {
                updateValueRows.push({ id: vid, name: String(ref.value) })
              }
            } else {
              newValueRows.push({
                name: String(ref.value),
                attribute_id: ref.id,
              })
            }
          } else if (attr.type === AttributeType.TOGGLE) {
            const seeded = (attr.values ?? []).find(
              (v) => v.name === String(ref.value),
            )
            if (seeded) {
              toggleLinks.push({
                [Modules.PRODUCT]: { product_id },
                [MercurModules.PRODUCT_ATTRIBUTE]: {
                  product_attribute_value_id: seeded.id,
                },
              })
            }
            for (const vid of linkedByAttr.get(ref.id) ?? []) {
              if (!seeded || vid !== seeded.id) {
                dismissLinks.push({
                  [Modules.PRODUCT]: { product_id },
                  [MercurModules.PRODUCT_ATTRIBUTE]: {
                    product_attribute_value_id: vid,
                  },
                })
              }
            }
          }
        }

        return { newValueRows, updateValueRows, toggleLinks, dismissLinks }
      },
    )

    const createdSwapValues = createProductAttributeValuesStep(
      swapPlan.newValueRows,
    )

    when(
      { swapPlan },
      ({ swapPlan }) => swapPlan.updateValueRows.length > 0,
    ).then(() =>
      updateProductAttributeValuesStep({ values: swapPlan.updateValueRows }),
    )

    const swapLinks = transform(
      { input, swapPlan, createdSwapValues },
      ({ input, swapPlan, createdSwapValues }) => {
        const product_id = input.product_id
        const links: LinkDefinition[] = (
          createdSwapValues as { id: string }[]
        ).map((v) => ({
          [Modules.PRODUCT]: { product_id },
          [MercurModules.PRODUCT_ATTRIBUTE]: {
            product_attribute_value_id: v.id,
          },
        }))
        return [...links, ...swapPlan.toggleLinks]
      },
    )

    dismissRemoteLinkStep(swapPlan.dismissLinks).config({
      name: "upd-pa-dismiss-value-links",
    })

    createRemoteLinkStep(swapLinks).config({ name: "upd-pa-value-links" })

    const scopedPlans = transform(
      { attributesQuery, resolvedUpdate },
      ({ attributesQuery, resolvedUpdate }) => {
        const attrsById = new Map(
          ((attributesQuery.data ?? []) as ProductAttributeDTO[]).map((a) => [
            a.id,
            a,
          ]),
        )
        const plans: ScopedAxisValuesPlan[] = []
        for (const ref of resolvedUpdate) {
          const attr = attrsById.get(ref.id)
          if (!attr || !isAxis(attr) || !attr.product_id) {
            continue
          }
          const valueIds = new Set((attr.values ?? []).map((v) => v.id))
          plans.push({
            attribute_id: ref.id,
            product_option_id: attr.product_option_id as string,
            add_names: (ref.add ?? [])
              .filter((a): a is { value: string } => typeof a !== "string")
              .map((a) => a.value),
            remove_value_ids: (ref.remove ?? []).filter((id) =>
              valueIds.has(id),
            ),
          })
        }
        return plans
      },
    )

    const scopedSync = syncScopedAxisValuesStep({
      product_id: input.product_id,
      plans: scopedPlans,
    })

<<<<<<< HEAD
    const scopedLinks = transform(
      { input, scopedSync },
      ({ input, scopedSync }) => {
        const link = (vid: string): LinkDefinition => ({
=======
    const removeValueInput = transform(
      { exclusivePlan, detached },
      ({ exclusivePlan }) => ({ ids: exclusivePlan.removeIds }),
    )

    const exclusiveDismissLinks = transform(
      { input, exclusivePlan },
      ({ input, exclusivePlan }) =>
        exclusivePlan.removeIds.map((vid) => ({
>>>>>>> origin/upstream/2.5.0-pin
          [Modules.PRODUCT]: { product_id: input.product_id },
          [MercurModules.PRODUCT_ATTRIBUTE]: {
            product_attribute_value_id: vid,
          },
<<<<<<< HEAD
        })
        return {
          add: scopedSync.created_value_ids.map(link),
          dismiss: scopedSync.removed_value_ids.map(link),
          created: scopedSync.created_value_ids.map((id) => ({ id })),
          deleted: scopedSync.removed_value_ids.map((id) => ({ id })),
=======
        })),
    )

    when(
      { exclusiveDismissLinks },
      ({ exclusiveDismissLinks }) => exclusiveDismissLinks.length > 0,
    ).then(() =>
      dismissRemoteLinkStep(exclusiveDismissLinks).config({
        name: "upd-pa-exclusive-dismiss-links",
      }),
    )

    when(
      { exclusivePlan },
      ({ exclusivePlan }) => exclusivePlan.shouldRemove,
    ).then(() =>
      deleteProductAttributeValuesWorkflow.runAsStep({
        input: removeValueInput,
      }),
    )

    const createdExclusiveValues = when(
      { exclusivePlan },
      ({ exclusivePlan }) => exclusivePlan.shouldAdd,
    ).then(() =>
      createProductAttributeValuesWorkflow.runAsStep({
        input: {
          attribute_id: exclusivePlan.attribute_id,
          values: exclusivePlan.addValues,
        },
      }),
    )

    const optionValueUpdates = transform(
      { input, subsetPlan, exclusivePlan, createdExclusiveValues },
      ({ input, subsetPlan, exclusivePlan, createdExclusiveValues }) => {
        const updates = [...subsetPlan.updates]
        const add = (
          (createdExclusiveValues ?? []) as {
            product_option_value_id?: string | null
          }[]
        )
          .map((v) => v.product_option_value_id)
          .filter((id): id is string => !!id)
        if (add.length) {
          updates.push({
            product_id: input.product_id,
            product_option_id: exclusivePlan.product_option_id,
            add,
          })
>>>>>>> origin/upstream/2.5.0-pin
        }
      },
    )

    dismissRemoteLinkStep(scopedLinks.dismiss).config({
      name: "upd-pa-exclusive-dismiss-links",
    })

    when(
      { scopedLinks },
      ({ scopedLinks }) => scopedLinks.dismiss.length > 0,
    ).then(() => {
      emitEventStep({
        eventName: ProductAttributeValueWorkflowEvents.DELETED,
        data: scopedLinks.deleted,
      }).config({ name: "upd-pa-exclusive-values-deleted" })
    })

<<<<<<< HEAD
    createRemoteLinkStep(scopedLinks.add).config({
      name: "upd-pa-exclusive-add-links",
    })

    when(
      { scopedLinks },
      ({ scopedLinks }) => scopedLinks.add.length > 0,
    ).then(() => {
      emitEventStep({
        eventName: ProductAttributeValueWorkflowEvents.CREATED,
        data: scopedLinks.created,
      }).config({ name: "upd-pa-exclusive-values-created" })
    })

    const renames = transform(
=======
    const renamePlan = transform(
>>>>>>> origin/upstream/2.5.0-pin
      { input, attributesQuery, resolvedUpdate },
      ({ input, attributesQuery, resolvedUpdate }) => {
        const attrsById = new Map(
          ((attributesQuery.data ?? []) as ProductAttributeDTO[]).map((a) => [
            a.id,
            a,
          ]),
        )
<<<<<<< HEAD
        return resolvedUpdate
          .filter((ref) => {
            const attr = attrsById.get(ref.id)
            return (
              ref.title !== undefined &&
              ref.title.trim().length > 0 &&
              !!attr?.product_id &&
              attr.product_id === input.product_id
            )
          })
          .map((ref) => ({
            id: ref.id,
            name: (ref.title as string).trim(),
            product_option_id:
              attrsById.get(ref.id)?.product_option_id ?? null,
          }))
=======
        const renames = resolvedUpdate.filter((ref) => {
          const attr = attrsById.get(ref.id)
          return (
            ref.title !== undefined &&
            ref.title.trim().length > 0 &&
            !!attr?.product_id &&
            attr.product_id === input.product_id
          )
        })
        const target = renames.length === 1 ? renames[0] : undefined
        return {
          should: !!target,
          id: target?.id ?? "",
          name: target?.title ?? "",
        }
>>>>>>> origin/upstream/2.5.0-pin
      },
    )

    when({ renames }, ({ renames }) => renames.length > 0).then(() => {
      renameScopedAttributesStep(renames)
      emitEventStep({
        eventName: ProductAttributeWorkflowEvents.UPDATED,
        data: transform({ renames }, ({ renames }) =>
          renames.map((r) => ({ id: r.id })),
        ),
      }).config({ name: "upd-pa-scoped-renamed" })
    })

    return new WorkflowResponse(void 0)
  },
)
