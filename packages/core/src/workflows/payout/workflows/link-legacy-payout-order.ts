import { BigNumberInput } from "@medusajs/framework/types"
import { MathBN, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  createRemoteLinkStep,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"
import { MercurModules, PayoutDTO } from "@mercurjs/types"

import { updatePayoutsStep } from "../steps"
import {
  CommissionLine,
  LegacyPayoutMetadata,
  PayoutOrder,
  UNATTRIBUTED_PAYOUT_FIELDS,
  UNATTRIBUTED_PAYOUT_STATUSES,
  UnattributedPayout,
  commissionLineFilters,
  coveredByUnattributedPayout,
  legacyPayoutAmountOf,
} from "../utils/payout-amounts"

export type LinkLegacyPayoutOrderWorkflowInput = {
  payout_id: string
  order_id: string
  /**
   * Name the order although the payout's amount is not what the 2.3 line
   * paid for it (order total minus its commission). Never skips the
   * currency check, and needs a `reason`.
   */
  force?: boolean
  /** Who names the order, e.g. the operator's email. Kept on the payout. */
  named_by?: string
  /** Why this order. Kept on the payout. */
  reason?: string
}

type LegacyPayout = UnattributedPayout & {
  order_id?: string | null
  status: string
  amount: BigNumberInput
  currency_code: string
}

type OrderToName = Pick<
  PayoutOrder,
  "id" | "created_at" | "seller" | "total" | "currency_code" | "credit_lines" | "items" | "shipping_methods"
>

export const validateLegacyPayoutOrderStepId = "validate-legacy-payout-order"

export const validateLegacyPayoutOrderStep = createStep(
  validateLegacyPayoutOrderStepId,
  async ({
    payout,
    order,
    existing,
    links,
    commission_lines,
    force,
    reason,
  }: {
    payout: LegacyPayout
    order: OrderToName
    existing: { id: string }[]
    links: { order_id: string }[]
    commission_lines: CommissionLine[]
    force?: boolean
    reason?: string
  }) => {
    if (payout.order_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Payout ${payout.id} already names order ${payout.order_id}`)
    }
    if (!payout.metadata?.[LegacyPayoutMetadata.UNATTRIBUTED]) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} is not a pre-upgrade payout that names no order`
      )
    }
    if (!(UNATTRIBUTED_PAYOUT_STATUSES as string[]).includes(payout.status)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} is ${payout.status} and moved no money, so it settles no order`
      )
    }
    if (existing.length) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Order ${order.id} already has payout ${existing[0].id}`)
    }
    const linkedElsewhere = links.find((link) => link.order_id !== order.id)
    if (linkedElsewhere) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} is linked to order ${linkedElsewhere.order_id}`
      )
    }
    if (!coveredByUnattributedPayout(order, [payout])) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} is not of the seller of order ${order.id}, or was made before the order was placed`
      )
    }
    if (payout.currency_code?.toLowerCase() !== order.currency_code?.toLowerCase()) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} is in ${payout.currency_code} and order ${order.id} in ${order.currency_code}`
      )
    }

    const { matches, expected } = legacyPayoutAmountOf(order, commission_lines, payout.amount)
    if (!matches && force !== true) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} paid ${MathBN.convert(payout.amount).toString()}, but order ${order.id} comes to ${expected} after commission; pass force and a reason to name it anyway`
      )
    }
    if (!matches && !reason?.trim()) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} paid another amount than order ${order.id} comes to, and naming it with force needs a reason`
      )
    }

    return new StepResponse({ forced: !matches, expected_amount: expected, named_at: new Date().toISOString() })
  }
)

export const linkLegacyPayoutOrderWorkflowId = "link-legacy-payout-order"

/**
 * Names the order of a payout made before the upgrade that backfill-payout-orders
 * could not tie to one. Until then createOrderPayoutsWorkflow skips the seller's
 * orders placed before that payout; run it again for them afterwards (its
 * `unattributed_order_ids` lists them).
 */
export const linkLegacyPayoutOrderWorkflow = createWorkflow(
  linkLegacyPayoutOrderWorkflowId,
  function (input: LinkLegacyPayoutOrderWorkflowInput) {
    const lockKey = transform({ input }, ({ input }) => `legacy-payout-order:${input.payout_id}`)

    acquireLockStep({ key: lockKey, timeout: 10, ttl: 60, executeOnSubWorkflow: true }).config({
      name: "legacy-payout-acquire-lock",
    })

    const { data: payout } = useQueryGraphStep({
      entity: "payout",
      fields: [...UNATTRIBUTED_PAYOUT_FIELDS, "order_id", "amount", "currency_code"],
      filters: { id: input.payout_id },
      options: { isList: false, throwIfKeyNotFound: true },
    }).config({ name: "legacy-payout-query" })

    const { data: order } = useQueryGraphStep({
      entity: "order",
      fields: [
        "id",
        "created_at",
        "total",
        "currency_code",
        "credit_lines.amount",
        "credit_lines.reference",
        "items.id",
        "shipping_methods.id",
        "seller.id",
        "seller.payout_account.id",
      ],
      filters: { id: input.order_id },
      options: { isList: false, throwIfKeyNotFound: true },
    }).config({ name: "legacy-payout-order-query" })

    const { data: existing } = useQueryGraphStep({
      entity: "payout",
      fields: ["id"],
      filters: { order_id: input.order_id },
    }).config({ name: "order-payout-query" })

    const { data: links } = useQueryGraphStep({
      // The link's entryPoint is only filled in when links load, after this
      // workflow is composed.
      entity: "order_payout",
      fields: ["order_id", "payout_id"],
      filters: { payout_id: input.payout_id },
    }).config({ name: "legacy-payout-links-query" })

    const commissionFilters = transform({ order }, ({ order }) =>
      commissionLineFilters([order as unknown as OrderToName])
    )

    const commissionLines = when(
      "legacy-order-with-commission-lines",
      { commissionFilters },
      ({ commissionFilters }) => commissionFilters.$or.length > 0
    ).then(() => {
      const { data } = useQueryGraphStep({
        entity: "commission_line",
        fields: ["amount", "item_id", "shipping_method_id"],
        filters: commissionFilters,
      }).config({ name: "legacy-order-commission-lines-query" })

      return data
    })

    const checked = validateLegacyPayoutOrderStep(
      transform(
        { input, payout, order, existing, links, commissionLines },
        ({ input, payout, order, existing, links, commissionLines }) => ({
          payout: payout as unknown as LegacyPayout,
          order: order as unknown as OrderToName,
          existing: existing as unknown as { id: string }[],
          links: links as unknown as { order_id: string }[],
          commission_lines: (commissionLines ?? []) as unknown as CommissionLine[],
          force: input.force,
          reason: input.reason,
        })
      )
    )

    createRemoteLinkStep([
      {
        [Modules.ORDER]: { order_id: input.order_id },
        [MercurModules.PAYOUT]: { payout_id: input.payout_id },
      },
    ])

    const updated = updatePayoutsStep(
      transform({ input, payout, checked }, ({ input, payout, checked }) => [
        {
          id: input.payout_id,
          order_id: input.order_id,
          metadata: {
            ...((payout as unknown as LegacyPayout).metadata ?? {}),
            order_named_after_upgrade: true,
            order_named_at: checked.named_at,
            ...(input.named_by?.trim() ? { order_named_by: input.named_by.trim() } : {}),
            ...(input.reason?.trim() ? { order_named_reason: input.reason.trim() } : {}),
            ...(checked.forced ? { order_named_with_force: true, expected_amount: checked.expected_amount } : {}),
          },
        },
      ])
    )

    releaseLockStep({ key: lockKey, executeOnSubWorkflow: true }).config({ name: "legacy-payout-release-lock" })

    return new WorkflowResponse(transform({ updated }, ({ updated }) => updated[0] as PayoutDTO))
  }
)
