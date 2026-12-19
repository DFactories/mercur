export const vendorProductCategoryFields = [
  "id",
  "name",
  "description",
  "handle",
  "is_active",
  "is_internal",
  "is_restricted",
  "rank",
  "parent_category_id",
  "created_at",
  "updated_at",
  "metadata",
  "*parent_category",
  "*category_children",
  "media_images.id",
  "media_images.url",
  "media_images.type",
  "media_images.is_thumbnail",
  "media_images.is_banner",
  "media_images.rank",
]

// A category's products are trimmed to the ones the store may reach, on every
// category of the answer (keepAccessibleProducts).
const vendorProductCategoryAllowedRelations = ["products"]

export const vendorProductCategoryQueryConfig = {
  list: {
    defaults: vendorProductCategoryFields,
    allowedRelations: vendorProductCategoryAllowedRelations,
    defaultLimit: 50,
    isList: true,
  },
  retrieve: {
    defaults: vendorProductCategoryFields,
    allowedRelations: vendorProductCategoryAllowedRelations,
    isList: false,
  },
}
