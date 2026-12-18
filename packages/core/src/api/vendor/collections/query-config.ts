export const defaultVendorCollectionFields = [
  "id",
  "title",
  "handle",
  "created_at",
  "updated_at",
  "metadata",
  "media_images.id",
  "media_images.url",
  "media_images.type",
  "media_images.is_thumbnail",
  "media_images.is_banner",
  "media_images.rank",
]

// The routes swap a collection's products for the ones the store's product
// list shows (wrapCollectionsWithProducts); the panel's list counts them.
export const retrieveTransformQueryConfig = {
  defaults: defaultVendorCollectionFields,
  allowedRelations: ["products"],
  isList: false,
}

export const listTransformQueryConfig = {
  ...retrieveTransformQueryConfig,
  isList: true,
}
