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

import { ProductChangeWorkflowEvents } from "../events"
import {
  confirmProductChangeValidationStep,
  confirmProductChangesStep,
  validateProductChangeRevisionStep,
} from "../steps"
import {
  productChangeLockKey,
  productEditLockKey,
} from "../utils/product-change-lock"
import { applyProductChangeActionsWorkflow } from "./apply-product-change-actions"

export type ConfirmProductChangeWorkflowInput = {
  ids: string[]
  confirmed_by?: string
  internal_note?: string
  external_note?: string
<<<<<<< HEAD
  /** The number of actions each request held when the operator reviewed it. */
  revisions?: Record<string, number>
=======
  no_notification?: boolean
>>>>>>> origin/upstream/2.5.0-pin
} & AdditionalData

export type ConfirmProductChangeWorkflowHooks = [
  Hook<"validate", { input: ConfirmProductChangeWorkflowInput }, unknown>,
  Hook<
    "productChangeConfirmed",
    {
      ids: string[]
      additional_data: Record<string, unknown> | undefined
    },
    unknown
  >,
]

export const confirmProductChangeWorkflowId = "confirm-product-change"

export const confirmProductChangeWorkflow: ReturnWorkflow<
  ConfirmProductChangeWorkflowInput,
  void,
  ConfirmProductChangeWorkflowHooks
> = createWorkflow(
  confirmProductChangeWorkflowId,
  function (input: ConfirmProductChangeWorkflowInput) {
    const validate = createHook("validate", { input })

    const { data: changedProducts } = useQueryGraphStep({
      entity: "product_change",
      fields: ["id", "product_id"],
      filters: { id: input.ids },
    }).config({ name: "pc-confirm-load-products" })

    const productLockKeys = transform(
      { changedProducts },
      ({ changedProducts }) =>
        Array.from(
          new Set(
            (changedProducts as { product_id: string }[]).map((change) =>
              productEditLockKey(change.product_id),
            ),
          ),
        ).sort(),
    )

    // Not on a sub-workflow: auto-confirm runs inside a save that already
    // holds this lock, and a lock with no owner does not re-enter.
    acquireLockStep({ key: productLockKeys, timeout: 10, ttl: 60 }).config({
      name: "pc-confirm-acquire-product-lock",
    })

    const lockKeys = transform({ input }, ({ input }) =>
      input.ids.map(productChangeLockKey),
    )

    // Auto-confirm runs this workflow as a step, where Medusa skips a lock
    // step unless it is told otherwise.
    acquireLockStep({
      key: lockKeys,
      timeout: 10,
      ttl: 60,
      executeOnSubWorkflow: true,
    }).config({
      name: "pc-confirm-acquire-lock",
    })

    const { data: changes } = useQueryGraphStep({
      entity: "product_change",
      fields: ["id", "status", "actions.id"],
      filters: { id: input.ids },
      options: { throwIfKeyNotFound: true },
    }).config({ name: "pc-load-changes" })

    confirmProductChangeValidationStep({
      changes,
      expected_ids: input.ids,
    })

    validateProductChangeRevisionStep({ changes, revisions: input.revisions })

    const confirmInput = transform({ input }, ({ input }) =>
      input.ids.map((id) => ({
        id,
        confirmed_by: input.confirmed_by,
        internal_note: input.internal_note,
        external_note: input.external_note,
      })),
    )

    confirmProductChangesStep(confirmInput)

    applyProductChangeActionsWorkflow.runAsStep({
      input: { change_ids: input.ids },
    })

    releaseLockStep({ key: lockKeys, executeOnSubWorkflow: true }).config({
      name: "pc-confirm-release-lock",
    })

    releaseLockStep({ key: productLockKeys }).config({
      name: "pc-confirm-release-product-lock",
    })

    emitEventStep({
      eventName: ProductChangeWorkflowEvents.CONFIRMED,
      data: transform({ input }, ({ input }) =>
        input.ids.map((id) => ({ id, no_notification: input.no_notification })),
      ),
    })

    const productChangeConfirmed = createHook("productChangeConfirmed", {
      ids: input.ids,
      additional_data: input.additional_data,
    })

    return new WorkflowResponse(void 0, {
      hooks: [validate, productChangeConfirmed],
    })
  },
)
