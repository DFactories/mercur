import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { IPayoutModuleService, MercurModules, UpdatePayoutDTO } from "@mercurjs/types"

import { sentToProvider } from "../utils/sent-to-provider"

export type UpdatePayoutsStepInput = UpdatePayoutDTO[]

// The module merges metadata on update and drops a key only when it is set
// to "", so putting the old object back would keep the keys this step added.
const metadataAsBefore = (
  before: Record<string, unknown> | null | undefined,
  now: Record<string, unknown> | null | undefined
) => {
  const restored: Record<string, unknown> = { ...(before ?? {}) }
  for (const key of Object.keys(now ?? {})) {
    if (!(key in restored)) {
      restored[key] = ""
    }
  }
  return restored
}

export const updatePayoutsStepId = "update-payouts"

export const updatePayoutsStep = createStep(
  updatePayoutsStepId,
  async (input: UpdatePayoutsStepInput, { container }) => {
    const service = container.resolve<IPayoutModuleService>(MercurModules.PAYOUT)
    const previous = input.length ? await service.listPayouts({ id: input.map((payout) => payout.id) }, { take: null }) : []
    const payouts = input.length ? await service.updatePayouts(input) : []
    const renaming = new Set(input.filter((payout) => "order_id" in payout || "metadata" in payout).map((p) => p.id))

    return new StepResponse(
      payouts,
      previous.map(({ id, account_id, amount, status, status_reason, data, order_id, metadata }) => ({
        id,
        account_id,
        amount,
        status,
        status_reason,
        data,
        ...(renaming.has(id) ? { order_id: order_id ?? null, metadata: metadata ?? null } : {}),
      }))
    )
  },
  async (previous, { container }) => {
    if (!previous?.length) {
      return
    }

    const service = container.resolve<IPayoutModuleService>(MercurModules.PAYOUT)
    const current = new Map(
      (
        await service.listPayouts(
          { id: previous.map((payout) => payout.id) },
          { select: ["id", "status", "data", "metadata"], take: null }
        )
      ).map((payout) => [payout.id, payout])
    )
    const restorable = previous
      .filter((payout) => {
        const now = current.get(payout.id)
        return now && !sentToProvider(now, payout)
      })
      .map((payout) =>
        "metadata" in payout ? { ...payout, metadata: metadataAsBefore(payout.metadata, current.get(payout.id)?.metadata) } : payout
      )
    // A payout that went out keeps its money fields, but the order it names
    // and its metadata still go back: a paid payout from before the upgrade
    // gets only those two from linkLegacyPayoutOrderWorkflow.
    const restored = new Set(restorable.map((payout) => payout.id))
    const renamed = previous
      .filter((payout) => "order_id" in payout && current.has(payout.id) && !restored.has(payout.id))
      .map(({ id, order_id, metadata }) => ({
        id,
        order_id,
        metadata: metadataAsBefore(metadata, current.get(id)?.metadata),
      }))

    if (restorable.length || renamed.length) {
      await service.updatePayouts([...restorable, ...renamed])
    }
  }
)
