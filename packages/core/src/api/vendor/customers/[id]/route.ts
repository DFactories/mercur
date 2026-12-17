import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

<<<<<<< HEAD
import { keepOwnCustomerGroups, validateSellerCustomer } from "../helpers"
=======
import { filterSellerCustomerGroups, validateSellerCustomer } from "../helpers"
>>>>>>> origin/upstream/2.5.0-pin

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<HttpTypes.VendorCustomerResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const sellerId = req.seller_context!.seller_id

  await validateSellerCustomer(req.scope, sellerId, req.params.id)

  const {
    data: [customer],
  } = await query.graph({
    entity: "customer",
    fields: req.queryConfig.fields,
    filters: { id: req.params.id },
  })

  if (!customer) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Customer with id ${req.params.id} was not found`
    )
  }

<<<<<<< HEAD
  await keepOwnCustomerGroups(req.scope, sellerId, [customer])

  res.json({ customer })
=======
  const [filteredCustomer] = await filterSellerCustomerGroups(
    req.scope,
    sellerId,
    [customer]
  )

  res.json({ customer: filteredCustomer })
>>>>>>> origin/upstream/2.5.0-pin
}
