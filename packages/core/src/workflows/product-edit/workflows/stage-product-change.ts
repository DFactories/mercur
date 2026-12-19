import {
  createHook,
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { z } from "@medusajs/framework/zod"
import {
  acquireLockStep,
  emitEventStep,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"
import {
  CreateProductChangeActionDTO,
  ProductChangeDTO,
  ProductChangeStatus,
} from "@mercurjs/types"

import { ProductChangeWorkflowEvents } from "../events"
import {
  appendProductChangeActionsStep,
  createProductChangeActionsStep,
  createProductChangesStep,
} from "../steps"
import {
  collapseProductChangeActions,
  type CollapsibleProductChangeAction,
} from "../utils/collapse-product-change-actions"
import { productChangeLockKey } from "../utils/product-change-lock"
import { autoConfirmProductChangeWorkflow } from "./auto-confirm-product-change"
import { cancelProductChangeWorkflow } from "./cancel-product-change"

export type StageProductChangeWorkflowInput = {
  product_id: string
  created_by?: string
  actions: Array<
    Omit<CreateProductChangeActionDTO, "product_change_id">
  >
  internal_note?: string
  external_note?: string
  auto_confirm?: boolean
  /**
   * The actor's open request on this product. When set the actions are added
   * to it instead of opening a second request.
   */
  existing_change_id?: string | null
  no_notification?: boolean
}

export const stageProductChangeWorkflowId = "stage-product-change"

const autoConfirmResult = z
  .object({ auto_confirm: z.boolean().optional() })
  .optional()

export const stageProductChangeWorkflow = createWorkflow(
  stageProductChangeWorkflowId,
  function (input: StageProductChangeWorkflowInput) {
    const { data: products } = useQueryGraphStep({
      entity: "product",
      fields: ["id", "status"],
      filters: transform({ input }, ({ input }) => ({ id: input.product_id })),
    }).config({ name: "stage-product-change-load-product" })

    const createdChangeId = when(
      "stage-create-product-change",
      { input },
      ({ input }) => !input.existing_change_id,
    ).then(() => {
      const changes = createProductChangesStep(
        transform({ input }, ({ input }) => [
          {
            product_id: input.product_id,
            created_by: input.created_by,
            status: ProductChangeStatus.PENDING,
            internal_note: input.internal_note,
            external_note: input.external_note,
          },
        ]),
      )

      const stampedActions = transform(
        { input, changes },
        ({ input, changes }) => {
          const product_change_id = changes[0]?.id as string
          return input.actions.map(
            (a) =>
              ({
                ...a,
                product_change_id,
              }) as CreateProductChangeActionDTO,
          )
        },
      )

      createProductChangeActionsStep(stampedActions)

      emitEventStep({
        eventName: ProductChangeWorkflowEvents.CREATED,
        data: transform({ input, changes }, ({ input, changes }) => ({
          id: changes[0]?.id,
          no_notification: input.no_notification,
        })),
      }).config({ name: "emit-product-change-created" })

      return transform({ changes }, ({ changes }) => changes[0]?.id as string)
    })

    const appendedActions = when(
      "stage-append-product-change",
      { input },
      ({ input }) => !!input.existing_change_id,
    ).then(() => {
      const lockKey = transform({ input }, ({ input }) =>
        productChangeLockKey(input.existing_change_id as string),
      )

      // Every caller runs this workflow as a step, where Medusa skips a lock
      // step unless it is told otherwise.
      acquireLockStep({
        key: lockKey,
        timeout: 10,
        ttl: 30,
        executeOnSubWorkflow: true,
      })

      const appended = appendProductChangeActionsStep(
        transform({ input }, ({ input }) => ({
          change_id: input.existing_change_id as string,
          actions: input.actions,
        })),
      )

      releaseLockStep({ key: lockKey, executeOnSubWorkflow: true })

      return appended
    })

    when(
      "stage-emit-product-change-updated",
      { input, appendedActions },
      ({ input, appendedActions }) =>
        !!input.existing_change_id && !!appendedActions?.length,
    ).then(() => {
      emitEventStep({
        eventName: ProductChangeWorkflowEvents.UPDATED,
        data: transform(
          { input, appendedActions },
          ({ input, appendedActions }) => ({
            id: input.existing_change_id,
            action_ids: (appendedActions ?? []).map(
              (action: { id: string }) => action.id,
            ),
          }),
        ),
      }).config({ name: "emit-product-change-updated" })
    })

    const changeId = transform(
      { input, createdChangeId },
      ({ input, createdChangeId }) =>
        (input.existing_change_id ?? createdChangeId) as string,
    )

    const { data: stagedChanges } = useQueryGraphStep({
      entity: "product_change",
      fields: ["*"],
      filters: transform({ changeId }, ({ changeId }) => ({ id: changeId })),
    }).config({ name: "stage-load-change-for-hook" })

    const setAutoConfirm = createHook(
      "setAutoConfirm",
      {
        product: transform({ products }, ({ products }) => products[0]),
        product_change: transform(
          { stagedChanges },
          ({ stagedChanges }) => stagedChanges[0],
        ),
        actions: transform({ input, changeId }, ({ input, changeId }) =>
          input.actions.map(
            (a) =>
              ({
                ...a,
                product_change_id: changeId,
              }) as CreateProductChangeActionDTO,
          ),
        ),
        created_by: input.created_by,
      },
      { resultValidator: autoConfirmResult },
    )
    const setAutoConfirmResult = setAutoConfirm.getResult()

    // A save joining an open request never forces it through: the request is
    // confirmed only if everything in it is low risk.
    autoConfirmProductChangeWorkflow.runAsStep({
      input: transform(
        { changeId, input, setAutoConfirmResult },
        ({ changeId, input, setAutoConfirmResult }) => ({
          change_id: changeId,
          confirmed_by: input.created_by,
          no_notification: input.no_notification,
          force:
            !input.existing_change_id &&
            (setAutoConfirmResult?.auto_confirm ?? !!input.auto_confirm),
        }),
      ),
    })

    // Held while deciding, so a save appending at the same moment is either
    // counted here or refused for joining a canceled request, never lost.
    const stagedLockKey = transform({ changeId }, ({ changeId }) =>
      productChangeLockKey(changeId),
    )

    acquireLockStep({
      key: stagedLockKey,
      timeout: 10,
      ttl: 30,
      executeOnSubWorkflow: true,
    }).config({
      name: "stage-lock-staged-change",
    })

    const { data: staged } = useQueryGraphStep({
      entity: "product_change",
      fields: [
        "id",
        "status",
        "actions.id",
        "actions.product_id",
        "actions.action",
        "actions.details",
        "actions.ordering",
        "actions.created_at",
      ],
      filters: transform({ changeId }, ({ changeId }) => ({ id: changeId })),
    }).config({ name: "stage-load-staged-actions" })

    // Saves that cancel out (a field set back to its live value, or a save
    // that changed nothing) leave the operator nothing to review.
    when(
      "stage-cancel-empty-product-change",
      { staged },
      ({ staged }) => {
        const change = staged[0] as
          | { status: string; actions?: CollapsibleProductChangeAction[] | null }
          | undefined
        return (
          change?.status === ProductChangeStatus.PENDING &&
          !collapseProductChangeActions(change.actions ?? []).length
        )
      },
    ).then(() => {
      cancelProductChangeWorkflow.runAsStep({
        input: transform({ changeId, input }, ({ changeId, input }) => ({
          id: changeId,
          canceled_by: input.created_by,
        })),
      })
    })

    releaseLockStep({ key: stagedLockKey, executeOnSubWorkflow: true }).config({
      name: "stage-unlock-staged-change",
    })

    const { data: changes } = useQueryGraphStep({
      entity: "product_change",
      fields: ["*"],
      filters: transform({ changeId }, ({ changeId }) => ({ id: changeId })),
    }).config({ name: "stage-load-product-change" })

    return new WorkflowResponse(
      transform(
        { changes },
        ({ changes }) => changes[0] as unknown as ProductChangeDTO,
      ),
      { hooks: [setAutoConfirm] },
    )
  },
)
