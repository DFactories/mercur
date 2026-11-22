import { Heading } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { SectionNoAccess, isForbidden, useCan } from "@mercurjs/dashboard-shared"
import { RouteDrawer } from "@components/modals"
import { useShippingOption } from "@hooks/api/shipping-options"
import { EditShippingOptionForm } from "./_components/edit-shipping-option-form"
import { FulfillmentSetType } from "@pages/settings/locations/_common/constants"

const LocationServiceZoneShippingOptionEdit = () => {
  const { t } = useTranslation()

  const { location_id, so_id } = useParams()

  const canViewShippingOptions = useCan("shipping_options")

  // Retrieved by id. Picking it out of the list read only the list's first
  // page (20 rows), so an option past it — easy once per-cart freight options
  // accumulate — opened as "not found". The route answers 404 itself.
  const {
    shipping_option: shippingOption,
    isError,
    error,
  } = useShippingOption(
    so_id!,
    { fields: "+service_zone.fulfillment_set.type" },
    { enabled: canViewShippingOptions }
  )

  const isNoAccess = !canViewShippingOptions || isForbidden(error)

  if (isError && !isNoAccess) {
    throw error
  }

  const isPickup =
    shippingOption?.service_zone.fulfillment_set.type ===
    FulfillmentSetType.Pickup

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>
            {t(
              `stockLocations.${isPickup ? "pickupOptions" : "shippingOptions"}.edit.header`
            )}
          </Heading>
        </RouteDrawer.Title>
      </RouteDrawer.Header>
      {isNoAccess && <SectionNoAccess />}
      {shippingOption && (
        <EditShippingOptionForm
          shippingOption={shippingOption}
          locationId={location_id!}
          type={
            shippingOption.service_zone.fulfillment_set
              .type as FulfillmentSetType
          }
        />
      )}
    </RouteDrawer>
  )
}

export const Component = LocationServiceZoneShippingOptionEdit
