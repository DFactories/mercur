// Route: /products/:id/metadata
import { useParams } from "react-router-dom"
import { MetadataForm } from "@components/forms/metadata-form/metadata-form"
import { usePendingProduct, useUpdateProduct } from "@hooks/api"

export const Component = () => {
  const { id } = useParams()

  const { product, isPending, isError, error } = usePendingProduct(id!)

  const { mutateAsync, isPending: isMutating } = useUpdateProduct(
    product?.id || id!
  )

  if (isError) {
    throw error
  }

  return (
    <MetadataForm
      metadata={product?.metadata}
      hook={mutateAsync}
      isPending={isPending}
      isMutating={isMutating}
    />
  )
}
