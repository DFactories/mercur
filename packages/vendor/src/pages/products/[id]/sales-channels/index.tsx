// Route: /products/:id/sales-channels
import { useParams } from "react-router-dom"

import { RouteFocusModal } from "@components/modals"
import { usePendingProduct } from "@hooks/api/products"
import { EditSalesChannelsForm } from "./edit-sales-channels-form"

export const Component = () => {
  const { id } = useParams()
  const { product, isLoading, isError, error } = usePendingProduct(id!)

  if (isError) {
    throw error
  }

  return (
    <RouteFocusModal>
      {!isLoading && product && <EditSalesChannelsForm product={product} />}
    </RouteFocusModal>
  )
}
