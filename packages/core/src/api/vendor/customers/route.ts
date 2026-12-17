import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

<<<<<<< HEAD
import { keepOwnCustomerGroups } from "./helpers"
=======
import { validateSellerCustomerGroup } from "../customer-groups/helpers"
import { filterSellerCustomerGroups } from "./helpers"
import { VendorGetCustomersParamsType } from "./validators"
>>>>>>> origin/upstream/2.5.0-pin

export const GET = async (
  req: AuthenticatedMedusaRequest<unknown, VendorGetCustomersParamsType>,
  res: MedusaResponse<HttpTypes.VendorCustomerListResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const sellerId = req.seller_context!.seller_id

  if (req.validatedQuery.groups) {
    await validateSellerCustomerGroup(
      req.scope,
      sellerId,
      req.validatedQuery.groups
    )
  }

  const { data: customers, metadata } = await query.graph({
    entity: "customer",
    fields: req.queryConfig.fields,
    filters: req.filterableFields,
    pagination: req.queryConfig.pagination,
  })

  await keepOwnCustomerGroups(req.scope, req.seller_context!.seller_id, customers)

  res.json({
    customers: await filterSellerCustomerGroups(req.scope, sellerId, customers),
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  })
}
