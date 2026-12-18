import {
  DeleteResponse,
  PaginatedResponse,
  SalesChannelDTO,
} from "@medusajs/types"
import {
  ProductChangeStatus,
  ProductDTO,
  ProductVariantDTO,
} from "../product/common"
import { ProductStatus } from "../product/status"

export interface AdminProductResponse {
  product: ProductDTO
}

export type AdminProductListResponse = PaginatedResponse<{
  products: ProductDTO[]
}>

export type AdminProductDeleteResponse = DeleteResponse<"product">

export interface AdminProductVariantResponse {
  variant: ProductVariantDTO
}

export type AdminProductVariantListResponse = PaginatedResponse<{
  variants: ProductVariantDTO[]
}>

export interface VendorProductResponse {
  /**
   * The product's details.
   */
  product: VendorProduct
}

export type VendorProductListResponse = PaginatedResponse<{
  /**
   * The list of products.
   */
  products: VendorProduct[]
}>

export interface VendorProductVariantResponse {
  /**
   * The product variant's details, and whether its product may be changed.
   */
  variant: ProductVariantDTO & Pick<VendorProduct, "is_editable">
}

export type VendorProductVariantListResponse = PaginatedResponse<{
  /**
   * The list of product variants.
   */
  variants: ProductVariantDTO[]
}>

export interface VendorDeleteResponse {
  /**
   * The ID of the deleted resource.
   */
  id: string
  /**
   * The type of the deleted resource.
   */
  object: string
  /**
   * Whether the resource was deleted.
   */
  deleted: boolean
}

export interface VendorProduct extends ProductDTO {
  sales_channels?: SalesChannelDTO[];
  /**
   * Whether the store asking may change the product: the store that made it,
   * or the one store an operator-made product is assigned to. Every other
   * store only offers on it.
   */
  is_editable?: boolean
}
export type AdminProductChangeRequestType = "new_product" | "update" | "delete"

export interface AdminProductChangeRequestItem {
  id: string
  product_id: string
  status: ProductChangeStatus
  type: AdminProductChangeRequestType
  action_count: number
  product_title: string
  product_thumbnail: string | null
  product_status: ProductStatus
  seller_id: string
  seller_name: string
  seller_handle: string
  created_by: string | null
  external_note: string | null
  internal_note: string | null
  created_at: string
  updated_at: string
}

export type AdminProductChangeRequestListResponse = PaginatedResponse<{
  product_changes: AdminProductChangeRequestItem[]
}>
