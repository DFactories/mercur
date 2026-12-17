import { Modules } from "@medusajs/framework/utils"
import { AdditionalData, LinkDefinition } from "@medusajs/framework/types"
import {
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  dismissRemoteLinkStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"
import { AttributeType, MercurModules } from "@mercurjs/types"

import {
  deleteProductAttributeValuesStep,
  detachVariantAxesFromProductStep,
  validateProductAttributesNotRequiredStep,
} from "../steps"
import { deleteProductAttributesWorkflow } from "./delete-product-attributes"

export type RemoveProductAttributesFromProductWorkflowInput = {
  product_id: string
  remove: string[]
  readd?: string[]
} & AdditionalData

export const removeProductAttributesFromProductWorkflowId =
  "remove-product-attributes-from-product"

export const removeProductAttributesFromProductWorkflow = createWorkflow(
  removeProductAttributesFromProductWorkflowId,
  function (input: RemoveProductAttributesFromProductWorkflowInput) {
    const attributesQuery = useQueryGraphStep({
      entity: "product_attribute",
      filters: { id: input.remove },
      fields: [
        "id",
        "name",
        "type",
        "is_required",
        "is_variant_axis",
        "product_id",
        "product_option_id",
      ],
    }).config({ name: "rm-pa-attributes" })

    validateProductAttributesNotRequiredStep(
      transform({ attributesQuery, input }, ({ attributesQuery, input }) => {
        const readd = new Set(input.readd ?? [])
        return (attributesQuery.data ?? [])
          .filter((a) => !readd.has(a.id))
          .map((a) => ({
            id: a.id,
            name: a.name,
            is_required: !!a.is_required,
          }))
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
    }).config({ name: "rm-pa-product" })

    const plan = transform(
      { attributesQuery, productQuery, input },
      ({ attributesQuery, productQuery, input }) => {
        const product_id = input.product_id
        const axisOptionIds: string[] = []
        const scopedAttrIds: string[] = []
        // The formatter reads the selected axis subset from the pivot, so axis
        // links must be cleaned up alongside non-axis ones.
        const dismissAttrIds = new Set<string>()
        // A global TEXT/UNIT attribute holds one value row per product; it
        // dies with the link instead of staying behind linked to nothing.
        const perProductAttrIds = new Set<string>()

        for (const a of (attributesQuery.data ?? []) as {
          id: string
          type: AttributeType
          is_variant_axis: boolean
          product_id: string | null
          product_option_id: string | null
        }[]) {
          const isAxis =
            a.type === AttributeType.MULTI_SELECT &&
            !!a.is_variant_axis &&
            !!a.product_option_id
          // Another product's scoped attribute is not this product's to delete.
          const isScoped = a.product_id === product_id

          dismissAttrIds.add(a.id)
          if (
            !isScoped &&
            (a.type === AttributeType.TEXT || a.type === AttributeType.UNIT)
          ) {
            perProductAttrIds.add(a.id)
          }

          if (isAxis) {
            axisOptionIds.push(a.product_option_id as string)
          }
          if (isScoped) {
            scopedAttrIds.push(a.id)
          }
        }

        // A link to a deleted value row reads back as undefined.
        const linkedValues = (productQuery.data?.product_attribute_values ??
          []) as ({ id: string; attribute?: { id: string } } | undefined)[]
        const dismissLinks: LinkDefinition[] = linkedValues
          .filter(
            (v): v is { id: string; attribute: { id: string } } =>
              !!v?.attribute && dismissAttrIds.has(v.attribute.id),
          )
          .map((v) => ({
            [Modules.PRODUCT]: { product_id },
            [MercurModules.PRODUCT_ATTRIBUTE]: {
              product_attribute_value_id: v.id,
            },
          }))

        const perProductValueIds = linkedValues
          .filter(
            (v): v is { id: string; attribute: { id: string } } =>
              !!v?.attribute && perProductAttrIds.has(v.attribute.id),
          )
          .map((v) => v.id)

        return { axisOptionIds, scopedAttrIds, dismissLinks, perProductValueIds }
      },
    )

    when({ plan }, ({ plan }) => plan.axisOptionIds.length > 0).then(() =>
      detachVariantAxesFromProductStep({
        product_id: input.product_id,
        product_option_ids: plan.axisOptionIds,
      }),
    )

    // Not inside when(): before Medusa 2.22.7 a step renamed there rolls back with no input
    // (medusajs/medusa#17162), so a failed save kept its links dismissed. An empty list is a no-op.
    dismissRemoteLinkStep(plan.dismissLinks).config({
      name: "rm-pa-dismiss-value-links",
    })

    when({ plan }, ({ plan }) => plan.perProductValueIds.length > 0).then(() =>
      deleteProductAttributeValuesStep(plan.perProductValueIds),
    )

    when({ plan }, ({ plan }) => plan.scopedAttrIds.length > 0).then(() =>
      deleteProductAttributesWorkflow.runAsStep({
        input: { ids: plan.scopedAttrIds },
      }),
    )

    return new WorkflowResponse(void 0)
  },
)
