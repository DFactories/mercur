import { MedusaContainer } from "@medusajs/framework"
import { refetchEntity } from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

export const refetchSalesChannel = async (
  id: string,
  scope: MedusaContainer,
  fields: string[]
) => {
  return await refetchEntity({
    entity: "sales_channel",
    idOrFilter: id,
    scope,
    fields,
  })
}

export const ensureSalesChannelsAvailable = async (
  scope: MedusaContainer,
  salesChannelIds: string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: found } = await query.graph({
    entity: "sales_channel",
    fields: ["id"],
    filters: { id: salesChannelIds, is_disabled: false },
  })
  const available = new Set(found.map(({ id }) => id))
  const missing = salesChannelIds.filter((id) => !available.has(id))

  if (missing.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Sales channel with id: ${missing.join(", ")} was not found`
    )
  }
}
