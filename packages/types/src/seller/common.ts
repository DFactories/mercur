export type SellerModuleOptions = {
  invite_valid_duration?: number
  jwt_secret?: string
  vendor_url?: string
}

export enum SellerRole {
  SELLER_ADMINISTRATION = "role_seller_administration",
  INVENTORY_MANAGEMENT = "role_seller_inventory_management",
  ORDER_MANAGEMENT = "role_seller_order_management",
  ACCOUNTING = "role_seller_accounting",
  SUPPORT = "role_seller_support",
  /**
   * An internal operator setting a store up on the producer's behalf.
   *
   * Everything Seller Administration can do to the CATALOGUE and the store
   * PROFILE, and nothing that belongs to the producer alone: no bank details,
   * no team changes, and — the reason the role exists — no publishing. The
   * whole point of assisted onboarding is that the producer sees the store
   * before it goes live, and until this role existed the only thing enforcing
   * that was the operator remembering not to press the button.
   *
   * It is granted from the ADMIN panel only. It is deliberately absent from
   * the vendor panel's own invite form: a producer has no reason to hand this
   * out, and a role that says "internal staff" should not be self-serve.
   */
  ASSISTED_OPERATOR = "role_seller_assisted_operator",
}

export enum SellerStatus {
  OPEN = "open",
  PENDING_APPROVAL = "pending_approval",
  SUSPENDED = "suspended",
  TERMINATED = "terminated",
}

export interface ProfessionalDetailsDTO {
  id: string
  corporate_name: string | null
  registration_number: string | null
  tax_id: string | null
  business_license: string | null
  health_permit: string | null
  created_at: Date
  updated_at: Date
}

export interface CreateProfessionalDetailsDTO {
  corporate_name?: string | null
  registration_number?: string | null
  tax_id?: string | null
  business_license?: string | null
  health_permit?: string | null
}

export interface UpdateProfessionalDetailsDTO {
  corporate_name?: string | null
  registration_number?: string | null
  tax_id?: string | null
  business_license?: string | null
  health_permit?: string | null
}

export interface PaymentDetailsDTO {
  id: string
  country_code: string | null
  holder_name: string | null
  bank_name: string | null
  iban: string | null
  bic: string | null
  routing_number: string | null
  account_number: string | null
  created_at: Date
  updated_at: Date
}

export interface CreatePaymentDetailsDTO {
  country_code?: string | null
  holder_name?: string | null
  bank_name?: string | null
  iban?: string | null
  bic?: string | null
  routing_number?: string | null
  account_number?: string | null
}

export interface UpdatePaymentDetailsDTO {
  country_code?: string
  holder_name?: string
  bank_name?: string | null
  iban?: string | null
  bic?: string | null
  routing_number?: string | null
  account_number?: string | null
}

export interface SellerAddressDTO {
  id: string
  name: string | null
  company: string | null
  first_name: string | null
  last_name: string | null
  address_1: string | null
  address_2: string | null
  city: string | null
  country_code: string | null
  province: string | null
  postal_code: string | null
  phone: string | null
  metadata: Record<string, unknown> | null
  created_at: Date
  updated_at: Date
}

export interface CreateSellerAddressDTO {
  name?: string | null
  company?: string | null
  first_name?: string | null
  last_name?: string | null
  address_1?: string | null
  address_2?: string | null
  city?: string | null
  country_code?: string | null
  province?: string | null
  postal_code?: string | null
  phone?: string | null
  metadata?: Record<string, unknown> | null
}

export interface UpdateSellerAddressDTO {
  name?: string | null
  company?: string | null
  first_name?: string | null
  last_name?: string | null
  address_1?: string | null
  address_2?: string | null
  city?: string | null
  country_code?: string | null
  province?: string | null
  postal_code?: string | null
  phone?: string | null
  metadata?: Record<string, unknown> | null
}

export interface MemberDTO {
  id: string
  email: string | null
  phone: string | null
  first_name: string | null
  last_name: string | null
  photo: string | null
  locale: string | null
  is_active: boolean
  metadata: Record<string, unknown> | null
  created_at: Date
  updated_at: Date
  deleted_at: Date | null
}

export interface CreateMemberDTO {
  email?: string | null
  phone?: string | null
  first_name?: string | null
  last_name?: string | null
  photo?: string | null
  locale?: string | null
  is_active?: boolean
  metadata?: Record<string, unknown> | null
}

export interface UpdateMemberDTO {
  email?: string | null
  phone?: string | null
  first_name?: string | null
  last_name?: string | null
  photo?: string | null
  locale?: string | null
  is_active?: boolean
  metadata?: Record<string, unknown> | null
}

export interface SellerMemberDTO {
  id: string
  seller: SellerDTO
  member: MemberDTO
  seller_id: string
  member_id: string
  is_owner: boolean
  metadata: Record<string, unknown> | null
  created_at: Date
  updated_at: Date
  role_id: string
}

export interface MemberInviteDTO {
  id: string
  email: string | null
  phone: string | null
  token_hash: string
  /**
   * The raw invite token. Only present on the result of creating or
   * resending an invite; it is never persisted or returned by reads.
   */
  token?: string
  accepted: boolean
  expires_at: Date
  role_id: string
  seller_id: string
  metadata: Record<string, unknown> | null
  created_at: Date
  updated_at: Date
}

export interface CreateMemberInviteDTO {
  email?: string | null
  phone?: string | null
  role_id: string
  seller_id: string
  metadata?: Record<string, unknown> | null
}

export interface SellerRegionDTO {
  id: string
  name: string
  currency_code: string
}

export interface SellerDTO {
  id: string
  name: string
  handle: string
  email: string | null
  phone: string | null
  phone_verified_at: Date | null
  description: string | null
  logo: string | null
  banner: string | null
  website_url: string | null
  external_id: string | null
  currency_code: string
  status: string
  status_reason: string | null
  approved_at: Date | null
  rejected_at: Date | null
  is_premium: boolean
  default_leadtime_to_ship: number | null
  closed_from: Date | null
  closed_to: Date | null
  closure_note: string | null
  professional_details: ProfessionalDetailsDTO | null
  address: SellerAddressDTO | null
  payment_details: PaymentDetailsDTO | null
  members: MemberDTO[]
  regions?: SellerRegionDTO[]
  metadata: Record<string, unknown> | null
  created_at: Date
  updated_at: Date
  deleted_at: Date | null
}

export interface SellerStatisticsInput {}

export interface SellerStatisticsOutput {
  total: number
  premium: number
  by_status: Record<SellerStatus, number>
}
