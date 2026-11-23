import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

import { getOrderGroupDetailWorkflow } from "../../../../../workflows/order-group"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<{
    order_group: HttpTypes.AdminOrderGroupResponse["order_group"] | null
  }>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: orderGroupOrders } = await query.graph({
    entity: "order_group_order",
    fields: ["order_group_id"],
    filters: {
      order_id: req.params.id,
    },
  })

  const link = orderGroupOrders[0]

  // An order that did not come from a checkout (older than order groups, or
  // made from a draft order) has no group. That is an answer, not an error: as
  // a 404 it took the admin's whole order page down with it.
  if (!link) {
    return res.json({ order_group: null })
  }

  const { result: order_group } = await getOrderGroupDetailWorkflow(
    req.scope
  ).run({
    input: {
      order_group_id: link.order_group_id,
      fields: req.queryConfig.fields ?? [],
    },
  })

  res.json({ order_group })
}
