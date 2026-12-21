import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export type VariantImageLinks = {
  variant_id: string
  add: string[]
  remove: string[]
}

type ApplyVariantImageLinksStepInput = {
  updates: VariantImageLinks[]
}

/**
 * The variant↔image methods (`addImageToVariant` / `removeImageFromVariant`)
 * live on the concrete implementation, not the public `IProductModuleService`
 * interface.
 */
interface VariantImageCapableProductService {
  addImageToVariant(
    data: Array<{ variant_id: string; image_id: string }>,
  ): Promise<unknown>
  removeImageFromVariant(
    data: Array<{ variant_id: string; image_id: string }>,
  ): Promise<unknown>
}

export const applyVariantImageLinksStepId = "pc-apply-variant-image-links"

/**
 * Variant images in Medusa are product images additionally linked to a
 * variant through the `product_variant_product_image` junction. Unlinking
 * drops the junction row only, leaving the image on the product.
 */
export const applyVariantImageLinksStep = createStep(
  applyVariantImageLinksStepId,
  async ({ updates }: ApplyVariantImageLinksStepInput, { container }) => {
    if (!updates.length) {
      return new StepResponse(void 0)
    }

    const productService = container.resolve(
      Modules.PRODUCT,
    ) as unknown as VariantImageCapableProductService

    const toAdd: Array<{ variant_id: string; image_id: string }> = []
    const toRemove: Array<{ variant_id: string; image_id: string }> = []

    for (const update of updates) {
      for (const image_id of update.add) {
        toAdd.push({ variant_id: update.variant_id, image_id })
      }
      for (const image_id of update.remove) {
        toRemove.push({ variant_id: update.variant_id, image_id })
      }
    }

    const { rows: present } = await container
      .resolve<{
        raw: (
          sql: string,
          bindings: unknown[],
        ) => Promise<{ rows: Array<{ variant_id: string; image_id: string }> }>
      }>(ContainerRegistrationKeys.PG_CONNECTION)
      .raw(
        `select variant_id, image_id from product_variant_product_image
          where variant_id = any(?) and deleted_at is null`,
        [updates.map((u) => u.variant_id)],
      )
    const key = (l: { variant_id: string; image_id: string }) =>
      `${l.variant_id} ${l.image_id}`
    const linked = new Set(present.map(key))
    const distinct = (links: typeof toAdd) => [
      ...new Map(links.map((l) => [key(l), l])).values(),
    ]
    // The link table has no unique index on the pair, so only a missing link is
    // added, once, and a removal asked for in the same request wins. Undone
    // only where this step changed something: a later failure must not drop a
    // link that was there before.
    const removing = new Set(toRemove.map(key))
    const added = distinct(
      toAdd.filter((l) => !linked.has(key(l)) && !removing.has(key(l))),
    )
    const removed = distinct(toRemove.filter((l) => linked.has(key(l))))

    if (added.length) {
      await productService.addImageToVariant(added)
    }
    if (removed.length) {
      await productService.removeImageFromVariant(removed)
    }

    return new StepResponse(void 0, { added, removed })
  },
  async (changed, { container }) => {
    if (!changed) {
      return
    }
    const productService = container.resolve(
      Modules.PRODUCT,
    ) as unknown as VariantImageCapableProductService
    if (changed.added.length) {
      await productService.removeImageFromVariant(changed.added)
    }
    if (changed.removed.length) {
      await productService.addImageToVariant(changed.removed)
    }
  },
)
