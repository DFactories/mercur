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
  declineProductChangeStep,
  validateProductChangeIsPendingStep,
  validateProductChangeRevisionStep,
} from "../steps"

export type RejectProductChangeWorkflowInput = {
  id: string
  declined_by?: string
  declined_reason?: string
  /** The number of actions the request held when the operator reviewed it. */
  revision?: number
} & AdditionalData

export type RejectProductChangeWorkflowHooks = [
  Hook<"validate", { input: RejectProductChangeWorkflowInput }, unknown>,
  Hook<
    "productChangeRejected",
    {
      id: string
      additional_data: Record<string, unknown> | undefined
    },
    unknown
  >,
]

export const rejectProductChangeWorkflowId = "reject-product-change"

export const rejectProductChangeWorkflow: ReturnWorkflow<
  RejectProductChangeWorkflowInput,
  void,
  RejectProductChangeWorkflowHooks
> = createWorkflow(
  rejectProductChangeWorkflowId,
  function (input: RejectProductChangeWorkflowInput) {
    const validate = createHook("validate", { input })

    const { data: changedProducts } = useQueryGraphStep({
      entity: "product_change",
      fields: ["id", "product_id"],
      filters: { id: input.id },
    }).config({ name: "pc-reject-load-product" })

    const productLockKey = transform(
      { changedProducts },
      ({ changedProducts }) =>
        (changedProducts as { product_id: string }[]).map((change) =>
          productEditLockKey(change.product_id),
        ),
    )

    acquireLockStep({ key: productLockKey, timeout: 10, ttl: 60 }).config({
      name: "pc-reject-acquire-product-lock",
    })

    const { data: changes } = useQueryGraphStep({
      entity: "product_change",
      fields: ["id", "status", "actions.id"],
      filters: { id: input.id },
      options: { throwIfKeyNotFound: true },
    }).config({ name: "pc-load-change" })

    const change = transform({ changes }, ({ changes }) => changes[0])

    validateProductChangeIsPendingStep({ change })

    const revisions = transform({ input }, ({ input }) =>
      input.revision === undefined ? undefined : { [input.id]: input.revision },
    )
    validateProductChangeRevisionStep({ changes, revisions })

    declineProductChangeStep({
      id: input.id,
      declined_by: input.declined_by,
      declined_reason: input.declined_reason,
    })

    releaseLockStep({ key: productLockKey }).config({
      name: "pc-reject-release-product-lock",
    })

    emitEventStep({
      eventName: ProductChangeWorkflowEvents.DECLINED,
      data: { id: input.id },
    })

    const productChangeRejected = createHook("productChangeRejected", {
      id: input.id,
      additional_data: input.additional_data,
    })

    return new WorkflowResponse(void 0, {
      hooks: [validate, productChangeRejected],
    })
  },
)
