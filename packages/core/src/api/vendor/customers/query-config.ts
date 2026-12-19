export const vendorCustomerFields = [
  "id",
  "email",
  "company_name",
  "first_name",
  "last_name",
  "phone",
  "has_account",
  "created_at",
  "updated_at",
  "metadata",
  "*addresses",
  "*groups",
]

// A buyer's groups are trimmed to the store's own (keepOwnCustomerGroups),
// whose members are its customers.
const vendorCustomerAllowedRelations = ["groups.customers"]

export const vendorCustomerQueryConfig = {
  list: {
    defaults: vendorCustomerFields,
    allowedRelations: vendorCustomerAllowedRelations,
    isList: true,
  },
  retrieve: {
    defaults: vendorCustomerFields,
    allowedRelations: vendorCustomerAllowedRelations,
    isList: false,
  },
}
