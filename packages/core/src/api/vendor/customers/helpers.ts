import { MedusaContainer } from "@medusajs/framework"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

export const validateSellerCustomer = async (
  scope: MedusaContainer,
  sellerId: string,
  customerId: string | string[]
) => {
  const ids = Array.isArray(customerId) ? customerId : [customerId]

  if (ids.length === 0) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: sellerCustomers } = await query.graph({
    entity: "seller_customer",
    filters: {
      seller_id: sellerId,
      customer_id: ids,
    },
    fields: ["customer_id"],
  })

  const ownedIds = new Set(sellerCustomers.map((row) => row.customer_id))
  const missingId = ids.find((id) => !ownedIds.has(id))

  if (missingId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Customer with id: ${missingId} was not found`
    )
  }
}

/** A buyer belongs to the customer groups of every store that serves it. */
export const keepOwnCustomerGroups = async (
  scope: MedusaContainer,
  sellerId: string,
  customers: { groups?: { id: string }[] | null }[]
) => {
  const groupIds = customers.flatMap((customer) =>
    (customer.groups ?? []).map((group) => group.id)
  )

  if (!groupIds.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: ownedLinks } = await query.graph({
    entity: "customer_group_seller",
    fields: ["customer_group_id"],
    filters: {
      seller_id: sellerId,
      customer_group_id: groupIds,
    },
  })

  const ownedGroupIds = new Set(ownedLinks.map((link) => link.customer_group_id))

  for (const customer of customers) {
    if (customer.groups) {
      customer.groups = customer.groups.filter((group) =>
        ownedGroupIds.has(group.id)
      )
    }
  }
}
