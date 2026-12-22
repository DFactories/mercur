import {
  createWorkflow,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { useQueryGraphStep } from "@medusajs/medusa/core-flows"
import {
  ProductAttributeBatchAdd,
  ProductAttributeBatchUpdate,
  ProductAttributeDTO,
} from "@mercurjs/types"

import { validateProductAttributeValueRefsStep } from "../steps"

export type ValidateProductAttributeBatchRefsWorkflowInput = {
  product_id: string
  add?: ProductAttributeBatchAdd[]
  update?: ProductAttributeBatchUpdate[]
}

export const validateProductAttributeBatchRefsWorkflowId =
  "validate-product-attribute-batch-refs"

/**
 * The checks the add and update workflows make on their own refs, made on the
 * whole batch before any of it is written. A batch removes, then adds, then
 * updates, and a refusal in a later part does not undo the earlier ones.
 */
export const validateProductAttributeBatchRefsWorkflow = createWorkflow(
  validateProductAttributeBatchRefsWorkflowId,
  function (input: ValidateProductAttributeBatchRefsWorkflowInput) {
    const refs = transform({ input }, ({ input }) => [
      ...(input.add ?? []).flatMap((ref) =>
        "id" in ref ? [{ id: ref.id, value_ids: ref.value_ids ?? [] }] : [],
      ),
      ...(input.update ?? []).map((ref) => ({
        id: ref.id,
        value_ids: [...(ref.value_ids ?? []), ...(ref.add ?? [])].filter(
          (a): a is string => typeof a === "string",
        ),
      })),
    ])

    const { data: attributes } = useQueryGraphStep({
      entity: "product_attribute",
      fields: ["id", "name", "type", "product_id", "values.id"],
      filters: { id: transform({ refs }, ({ refs }) => refs.map((r) => r.id)) },
    }).config({ name: "validate-pa-batch-attributes" })

    validateProductAttributeValueRefsStep(
      transform({ input, refs, attributes }, ({ input, refs, attributes }) => {
        const attrsById = new Map(
          ((attributes ?? []) as ProductAttributeDTO[]).map((a) => [a.id, a]),
        )
        return refs.flatMap(({ id, value_ids }) => {
          const attr = attrsById.get(id)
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
                  value_ids,
                },
              ]
            : []
        })
      }),
    )

    return new WorkflowResponse(void 0)
  },
)
