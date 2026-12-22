import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

type RawQuery = {
  raw: <T>(sql: string, bindings: unknown[]) => Promise<{ rows: T[] }>
}

type ImageLink = { variant_id: string; image_id: string }

type ProductSnapshot = {
  id: string
  tag_ids?: string[]
  category_ids?: string[]
  images?: { id: string; url: string; metadata: Record<string, unknown> | null }[]
  image_links?: ImageLink[]
  metadata?: Record<string, unknown> | null
}

type ProductRow = {
  id: string
  metadata: Record<string, unknown> | null
  tags?: { id: string }[]
  categories?: { id: string }[]
  images?: {
    id: string
    url: string
    rank: number
    metadata: Record<string, unknown> | null
  }[]
}

// `addImageToVariant` lives on the concrete service, not the public interface.
type ProductService = {
  listProducts: (
    filters: { id: string[] },
    config: { relations: string[] },
  ) => Promise<ProductRow[]>
  updateProducts: (id: string, data: Record<string, unknown>) => Promise<unknown>
  addImageToVariant: (data: ImageLink[]) => Promise<unknown>
}

const imageLinksOf = async (container: MedusaContainer, productIds: string[]) =>
  (
    await container
      .resolve<RawQuery>(ContainerRegistrationKeys.PG_CONNECTION)
      .raw<ImageLink>(
        `select pvpi.variant_id, pvpi.image_id
           from product_variant_product_image pvpi
           join image i on i.id = pvpi.image_id
          where i.product_id = any(?) and pvpi.deleted_at is null`,
        [productIds],
      )
  ).rows

export const snapshotProductUpdatesStepId = "pc-snapshot-product-updates"

/**
 * Medusa's batch product update reverts only the product's own columns when a
 * later write fails: tags and categories keep the request's, the images it
 * removed stay deleted along with their variant links, and metadata keys it
 * added stay, since a write merges metadata. Taken before the product update,
 * this puts back whatever the update touches.
 */
export const snapshotProductUpdatesStep = createStep(
  snapshotProductUpdatesStepId,
  async (
    input: { products: Array<Record<string, unknown> & { id: string }> },
    { container },
  ) => {
    const touched = input.products.filter(
      (p) =>
        p.tags !== undefined ||
        p.categories !== undefined ||
        p.images !== undefined ||
        p.metadata !== undefined,
    )
    if (!touched.length) {
      return new StepResponse(void 0, [] as ProductSnapshot[])
    }

    const service = container.resolve<ProductService>(Modules.PRODUCT)
    const current = await service.listProducts(
      { id: touched.map((p) => p.id) },
      { relations: ["tags", "categories", "images"] },
    )
    const links = touched.some((p) => p.images !== undefined)
      ? await imageLinksOf(
          container,
          touched.flatMap((p) => (p.images !== undefined ? [p.id] : [])),
        )
      : []

    const snapshots = touched.flatMap((update): ProductSnapshot[] => {
      const product = current.find((p) => p.id === update.id)
      if (!product) {
        return []
      }
      const images = [...(product.images ?? [])].sort((a, b) => a.rank - b.rank)
      return [
        {
          id: product.id,
          ...(update.tags !== undefined && {
            tag_ids: (product.tags ?? []).map((t) => t.id),
          }),
          ...(update.categories !== undefined && {
            category_ids: (product.categories ?? []).map((c) => c.id),
          }),
          ...(update.images !== undefined && {
            images: images.map(({ id, url, metadata }) => ({ id, url, metadata })),
            image_links: links.filter((l) => images.some((i) => i.id === l.image_id)),
          }),
          ...(update.metadata !== undefined && { metadata: product.metadata }),
        },
      ]
    })

    return new StepResponse(void 0, snapshots)
  },
  async (snapshots, { container }) => {
    if (!snapshots?.length) {
      return
    }
    const service = container.resolve<ProductService>(Modules.PRODUCT)

    for (const snapshot of snapshots) {
      const { id, tag_ids, category_ids, images, metadata } = snapshot
      let restoredMetadata: Record<string, unknown> | null | undefined
      if (metadata !== undefined) {
        // A write merges metadata and drops a key sent as "".
        const [now] = await service.listProducts({ id: [id] }, { relations: [] })
        restoredMetadata = metadata
          ? {
              ...Object.fromEntries(
                Object.keys(now?.metadata ?? {}).map((key) => [key, ""]),
              ),
              ...metadata,
            }
          : null
      }
      await service.updateProducts(id, {
        ...(tag_ids && { tag_ids }),
        ...(category_ids && { category_ids }),
        ...(images && { images }),
        ...(restoredMetadata !== undefined && { metadata: restoredMetadata }),
      })
    }

    const wanted = snapshots.flatMap((s) => s.image_links ?? [])
    if (wanted.length) {
      const present = await imageLinksOf(
        container,
        snapshots.flatMap((s) => (s.image_links ? [s.id] : [])),
      )
      const missing = wanted.filter(
        (w) =>
          !present.some(
            (p) => p.variant_id === w.variant_id && p.image_id === w.image_id,
          ),
      )
      if (missing.length) {
        await service.addImageToVariant(missing)
      }
    }
  },
)
