export const vendorProductVariantFields = [
  "id",
  "title",
  "sku",
  "ean",
  "upc",
  "isbn",
  "asin",
  "gtin",
  "barcode",
  "hs_code",
  "mid_code",
  "variant_rank",
  "weight",
  "length",
  "height",
  "width",
  "origin_country",
  "material",
  "metadata",
  "allow_backorder",
  "manage_inventory",
  "created_at",
  "updated_at",
  "product_id",
  "*product",
]

// The panel's variant table reads each variant's option values and stock.
const vendorProductVariantsAllowedRelations = [
  "options",
  "inventory_items.inventory.location_levels",
]

export const vendorProductVariantsQueryConfig = {
  list: {
    defaults: vendorProductVariantFields,
    allowedRelations: vendorProductVariantsAllowedRelations,
    defaultLimit: 50,
    isList: true,
  },
  retrieve: {
    defaults: vendorProductVariantFields,
    allowedRelations: vendorProductVariantsAllowedRelations,
    isList: false,
  },
}
