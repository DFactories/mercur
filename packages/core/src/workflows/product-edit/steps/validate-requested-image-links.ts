import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export const validateRequestedImageLinksStepId =
  "pc-validate-requested-image-links"

export const REQUEST_LINKS_MISSING_IMAGE_MESSAGE =
  "apiErrors.product.requestLinksMissingImage"

type ValidateRequestedImageLinksStepInput = {
  /** The images each product's variants are to be linked to. */
  links: { product_id: string; image_ids: string[] }[]
  /** The ids of the images a product keeps, where the request sets them. */
  kept: Record<string, string[]>
}

/**
 * A request can link a variant to an image the same request deletes, or that
 * the product lost after the save. The link then fails after the product
 * update, whose compensation does not bring images back, and the product was
 * left without them while the request stayed pending. Such a confirm is
 * refused before anything is written.
 */
export const validateRequestedImageLinksStep = createStep(
  validateRequestedImageLinksStepId,
  async (
    { links, kept }: ValidateRequestedImageLinksStepInput,
    { container },
  ) => {
    const unset = Array.from(
      new Set(links.map(({ product_id }) => product_id)),
    ).filter((id) => !(id in kept))

    const { data: live } = unset.length
      ? await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product",
          fields: ["id", "images.id"],
          filters: { id: unset },
        })
      : { data: [] }

    const images = new Map<string, Set<string>>(
      Object.entries(kept).map(([id, ids]) => [id, new Set(ids)]),
    )
    for (const product of live as {
      id: string
      images?: { id: string }[] | null
    }[]) {
      images.set(product.id, new Set((product.images ?? []).map((i) => i.id)))
    }

    if (
      links.some(({ product_id, image_ids }) =>
        image_ids.some((id) => !images.get(product_id)?.has(id)),
      )
    ) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        REQUEST_LINKS_MISSING_IMAGE_MESSAGE,
      )
    }

    return new StepResponse(void 0)
  },
)
