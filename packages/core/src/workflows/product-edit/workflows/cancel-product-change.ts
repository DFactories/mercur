import { AdditionalData } from "@medusajs/framework/types"
import {
  createHook,
  createWorkflow,
  transform,
  WorkflowResponse,
  type Hook,
  type ReturnWorkflow,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  emitEventStep,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"

import { productEditLockKey } from "../utils/product-change-lock"
import { ProductChangeWorkflowEvents } from "../events"
import {
  cancelProductChangeStep,
  validateProductChangeIsPendingStep,
} from "../steps"

export type CancelProductChangeWorkflowInput = {
  id: string
  canceled_by?: string
} & AdditionalData

export type CancelProductChangeWorkflowHooks = [
  Hook<"validate", { input: CancelProductChangeWorkflowInput }, unknown>,
  Hook<
    "productChangeCanceled",
    {
      id: string
      additional_data: Record<string, unknown> | undefined
    },
    unknown
  >,
]

export const cancelProductChangeWorkflowId = "cancel-product-change"

export const cancelProductChangeWorkflow: ReturnWorkflow<
  CancelProductChangeWorkflowInput,
  void,
  CancelProductChangeWorkflowHooks
> = createWorkflow(
  cancelProductChangeWorkflowId,
  function (input: CancelProductChangeWorkflowInput) {
    const validate = createHook("validate", { input })

    const { data: changedProducts } = useQueryGraphStep({
      entity: "product_change",
      fields: ["id", "product_id"],
      filters: { id: input.id },
    }).config({ name: "pc-cancel-load-product" })

    const productLockKey = transform(
      { changedProducts },
      ({ changedProducts }) =>
        (changedProducts as { product_id: string }[]).map((change) =>
          productEditLockKey(change.product_id),
        ),
    )

    // Not on a sub-workflow, where the save that runs it holds this lock.
    acquireLockStep({ key: productLockKey, timeout: 10, ttl: 60 }).config({
      name: "pc-cancel-acquire-product-lock",
    })

    const { data: changes } = useQueryGraphStep({
      entity: "product_change",
      fields: ["id", "status"],
      filters: { id: input.id },
      options: { throwIfKeyNotFound: true },
    }).config({ name: "pc-load-change" })

    const change = transform({ changes }, ({ changes }) => changes[0])

    validateProductChangeIsPendingStep({ change })

    cancelProductChangeStep({
      id: input.id,
      canceled_by: input.canceled_by,
    })

    releaseLockStep({ key: productLockKey }).config({
      name: "pc-cancel-release-product-lock",
    })

    emitEventStep({
      eventName: ProductChangeWorkflowEvents.CANCELED,
      data: { id: input.id },
    })

    const productChangeCanceled = createHook("productChangeCanceled", {
      id: input.id,
      additional_data: input.additional_data,
    })

    return new WorkflowResponse(void 0, {
      hooks: [validate, productChangeCanceled],
    })
  },
)
