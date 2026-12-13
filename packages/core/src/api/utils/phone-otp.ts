import {
  AuthenticatedMedusaRequest,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  AuthIdentityDTO,
  CustomerDTO,
  CustomerUpdatableFields,
  IAuthModuleService,
  ICustomerModuleService,
} from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  generateJwtToken,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"
import { z } from "zod"

import OtpModuleService, { otpTiming } from "../../modules/otp/service"
import { isSellerRole } from "../../modules/seller/utils/ensure-seller-default-roles"
import { createSmsIrClient } from "../../providers/smsir/client"
import {
  assertIranMobile,
  iranMobileVariants,
  normalizeIranPhone,
  PHONE_OTP_PROVIDER,
} from "./phone"

/**
 * Phone (OTP) authentication, implemented as thin custom routes rather than a
 * Medusa auth provider.
 *
 * Why no auth provider: an auth provider runs inside the Auth module's isolated
 * container and cannot reliably resolve the OTP module's service. These routes
 * run with the full request scope, so they verify the code via the OTP module
 * and mint the same session token Medusa's standard auth route returns — using
 * the public `generateJwtToken`. The "phone-otp" string below is only a
 * provider-identity label on the created auth identity; the email/password flow
 * is untouched.
 */

type ActorType = "member" | "customer"

/** Distinct OTP namespace so store-phone codes never collide with login codes. */
const SELLER_PHONE_ACTOR = "seller_phone"
const OTP_TEMPLATE_ID = Number(process.env.SMSIR_OTP_TEMPLATE_ID ?? 0)
const OTP_PARAM_NAME = process.env.SMSIR_OTP_PARAM_NAME ?? "CODE"

export const RequestOtpSchema = z.object({
  phone: z.string().min(8).max(20),
  /**
   * "login" requires an existing account for the phone; "register" requires
   * none. Omitted (e.g. external storefront) keeps the unified login=register
   * behavior with no existence check.
   */
  mode: z.enum(["login", "register"]).optional(),
})

export const VerifyOtpSchema = z.object({
  phone: z.string().min(8).max(20),
  code: z.string().min(4).max(10),
})

/**
 * Re-exported so the routes that already import phone helpers from here keep
 * working; the definitions live in `./phone`, which is also what the request
 * validators use, so a number can never pass one guard and fail the other.
 */
export { normalizeIranPhone }

type SellerModuleLike = {
  listMembers: (
    filters: Record<string, unknown>
  ) => Promise<Array<{ id: string; phone?: string | null }>>
  listSellers: (
    filters: Record<string, unknown>,
    config?: Record<string, unknown>
  ) => Promise<
    Array<{
      id: string
      phone?: string | null
      phone_verified_at?: Date | null
      members?: { id: string }[]
    }>
  >
}

/** Seller module surface used by the store-phone verification flow. */
type SellerServiceLike = SellerModuleLike & {
  retrieveSeller: (id: string) => Promise<{
    id: string
    phone?: string | null
    phone_verified_at?: Date | null
  }>
  updateSellers: (data: {
    id: string
    phone_verified_at?: Date | null
  }) => Promise<unknown>
}

type MemberInviteLite = {
  id: string
  seller_id: string
  role_id: string
  expires_at: Date | string
}

/** Seller module surface used by OTP-native (phone) invite acceptance. */
type InviteServiceLike = {
  listMembers: (
    filters: Record<string, unknown>
  ) => Promise<Array<{ id: string; phone?: string | null }>>
  createMembers: (
    data: Array<{ phone?: string | null }>
  ) => Promise<Array<{ id: string }>>
  listMemberInvites: (
    filters: Record<string, unknown>
  ) => Promise<MemberInviteLite[]>
  updateMemberInvites: (data: {
    id: string
    accepted: boolean
  }) => Promise<unknown>
  listSellerMembers: (
    filters: Record<string, unknown>
  ) => Promise<Array<{ id: string }>>
  createSellerMembers: (
    data: Array<{
      seller_id: string
      member_id: string
      role_id: string
      is_owner: boolean
    }>
  ) => Promise<unknown>
}

/** Pending (unaccepted, unexpired) invites for a phone, in any common format. */
async function findPendingInvitesByPhone(
  req: MedusaRequest,
  phone: string
): Promise<MemberInviteLite[]> {
  const seller = req.scope.resolve<InviteServiceLike>(MercurModules.SELLER)
  const invites = await seller.listMemberInvites({
    phone: iranMobileVariants(phone),
    accepted: false,
  })
  const now = Date.now()
  // A role other than a seller role is a row written before roles were
  // checked. Passed over rather than refused: refusing fails the sign-in.
  return invites.filter(
    (i) => new Date(i.expires_at).getTime() > now && isSellerRole(i.role_id)
  )
}

/**
 * OTP-native invite acceptance: when a phone with pending invites verifies, the
 * member is created (if needed) and added to each inviting seller with the
 * invite's role; the invites are marked accepted. Returns the member id.
 */
async function acceptInvitesByPhone(
  req: MedusaRequest,
  phone: string,
  invites: MemberInviteLite[]
): Promise<string> {
  const seller = req.scope.resolve<InviteServiceLike>(MercurModules.SELLER)

  let memberId = await findMemberIdByPhone(req, phone)
  if (!memberId) {
    const [member] = await seller.createMembers([{ phone }])
    memberId = member.id
  }

  for (const invite of invites) {
    const existing = await seller.listSellerMembers({
      seller_id: invite.seller_id,
      member_id: memberId,
    })
    if (!existing.length) {
      const owners = await seller.listSellerMembers({
        seller_id: invite.seller_id,
        is_owner: true,
      })
      await seller.createSellerMembers([
        {
          seller_id: invite.seller_id,
          member_id: memberId,
          role_id: invite.role_id,
          is_owner: owners.length === 0,
        },
      ])
    }
    await seller.updateMemberInvites({ id: invite.id, accepted: true })
  }

  return memberId
}

/**
 * Find an existing member (vendor user) by their *login* phone. Login identity is
 * the member phone only — the store phone (seller.phone) is a separate verified
 * contact, never a login credential.
 */
async function findMemberIdByPhone(
  req: MedusaRequest,
  phone: string
): Promise<string | undefined> {
  const seller = req.scope.resolve<SellerModuleLike>(MercurModules.SELLER)
  const members = await seller.listMembers({ phone: iranMobileVariants(phone) })
  return members[0]?.id
}

/**
 * A phone is "taken" (owned) when it's a member's login phone OR a *verified*
 * store phone. Unverified store phones don't lock anything — multiple stores may
 * hold the same unverified number, and the first to verify it wins. Used to gate
 * registration and store-phone verification.
 */
async function isPhoneTaken(
  req: MedusaRequest,
  phone: string
): Promise<boolean> {
  if (await findMemberIdByPhone(req, phone)) {
    return true
  }
  const seller = req.scope.resolve<SellerModuleLike>(MercurModules.SELLER)
  const sellers = await seller.listSellers({ phone: iranMobileVariants(phone) })
  return sellers.some((s) => !!s.phone_verified_at)
}

/** Every customer whose phone matches, in any common format; oldest first. */
async function listCustomersByPhone(
  customerService: ICustomerModuleService,
  phone: string
): Promise<CustomerDTO[]> {
  // `phone` is a real customer column but isn't in the typed filter props.
  const filters = { phone: iranMobileVariants(phone) } as Parameters<
    ICustomerModuleService["listCustomers"]
  >[0]
  // Oldest first so the pick is stable across sign-ins.
  return await customerService.listCustomers(filters, {
    order: { created_at: "ASC" },
  })
}

/** Prefer an account row when a guest row shares the number. */
const pickCustomer = (customers: CustomerDTO[]): CustomerDTO | undefined =>
  customers.find((c) => c.has_account) ?? customers[0]

/** Find an existing customer whose phone matches, in any common format. */
async function findCustomerByPhone(
  customerService: ICustomerModuleService,
  phone: string
): Promise<CustomerDTO | undefined> {
  return pickCustomer(await listCustomersByPhone(customerService, phone))
}

type HttpConfig = {
  jwtSecret: string
  jwtExpiresIn?: string
  jwtOptions?: Record<string, unknown>
}

async function mintSessionToken(
  req: MedusaRequest,
  authIdentity: AuthIdentityDTO,
  actorType: ActorType
): Promise<string> {
  const configModule = req.scope.resolve<{
    projectConfig: { http: HttpConfig }
  }>(ContainerRegistrationKeys.CONFIG_MODULE)
  const { http } = configModule.projectConfig

  const entityIdKey = `${actorType}_id`
  const entityId = (authIdentity.app_metadata?.[entityIdKey] ?? undefined) as
    | string
    | undefined

  // Mirror Medusa's generateJwtTokenForAuthIdentity: embed RBAC roles when the
  // actor already exists (it won't on first sign-in, before seller/customer
  // creation — which matches the emailpass register flow).
  let roles: string[] | undefined
  if (entityId) {
    try {
      const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: actorType,
        fields: ["rbac_roles.id"],
        filters: { id: entityId },
      })
      const rows = data as Array<{ rbac_roles?: Array<{ id: string }> }>
      roles = rows?.[0]?.rbac_roles?.map((r) => r.id)
    } catch {
      // actor type without RBAC roles (e.g. customer) — ignore
    }
  }

  return generateJwtToken(
    {
      actor_id: entityId ?? "",
      actor_type: actorType,
      auth_identity_id: authIdentity.id ?? "",
      app_metadata: { [entityIdKey]: entityId, roles },
      user_metadata: {},
    },
    {
      secret: http.jwtSecret,
      expiresIn: http.jwtExpiresIn,
      jwtOptions: http.jwtOptions,
    }
  )
}

/**
 * Ensure a customer entity exists and is linked to the verified phone auth
 * identity. Phone-only customers are allowed (Medusa's customer.email is
 * nullable) — but createCustomerAccountWorkflow requires an email, so we create
 * the customer directly via the module and link it ourselves. Idempotent: skips
 * when the auth identity already points at a customer.
 *
 * A reused row may be a guest's (`has_account: false`). Once a phone sign-in
 * opens it, it is an account, and code that reads `has_account` (the agent's
 * phone lookup, the phone-change check) must see that.
 */
async function ensureCustomerForAuthIdentity(
  req: MedusaRequest,
  authIdentity: AuthIdentityDTO,
  phone: string
): Promise<AuthIdentityDTO> {
  if (authIdentity.app_metadata?.customer_id) {
    return authIdentity
  }

  const customerService = req.scope.resolve<ICustomerModuleService>(
    Modules.CUSTOMER
  )

  const authModule = req.scope.resolve<IAuthModuleService>(Modules.AUTH)

  // Reuse an existing customer with this phone (a guest's, or one an operator
  // or a sales partner entered); otherwise create a phone-only one.
  //
  // NEVER a row somebody else already signs in to. A row's phone is free text
  // until an OTP proves it, so whoever registered with this number first would
  // otherwise share the account of the person who really holds it, from that
  // person's first sign-in on.
  const unclaimed: CustomerDTO[] = []
  for (const candidate of await listCustomersByPhone(customerService, phone)) {
    const holders = await authModule.listAuthIdentities({
      app_metadata: { customer_id: candidate.id },
    })
    if (!holders.some((holder) => holder.id !== authIdentity.id)) {
      unclaimed.push(candidate)
    }
  }

  let customer = pickCustomer(unclaimed)
  if (!customer) {
    const [created] = await customerService.createCustomers([
      { phone, has_account: true },
    ])
    customer = created
  } else if (!customer.has_account) {
    // Medusa allows one account row per email (unique on email+has_account):
    // when one exists, flipping this guest row would fail every sign-in, so it
    // stays a guest row and is linked as before.
    const emailHasAccount =
      !!customer.email &&
      (
        await customerService.listCustomers({
          email: customer.email,
          has_account: true,
        })
      ).length > 0
    if (!emailHasAccount) {
      // Before the link below: once the identity is linked, the early return
      // above means a failed write here would never be retried. `has_account`
      // is a real column the module writes; its typed update fields omit it.
      await customerService.updateCustomers(customer.id, {
        has_account: true,
      } as unknown as CustomerUpdatableFields)
    }
  }

  await authModule.updateAuthIdentities({
    id: authIdentity.id,
    app_metadata: {
      ...(authIdentity.app_metadata ?? {}),
      customer_id: customer.id,
    },
  })

  return authModule.retrieveAuthIdentity(authIdentity.id, {
    relations: ["provider_identities"],
  })
}

/**
 * Hand a freshly stored code to sms.ir, discarding it if delivery fails.
 *
 * The store and the transport are deliberately separate (see OtpModuleService),
 * which leaves one gap the caller has to close: a code is persisted before it is
 * sent, and persisting it starts the resend cooldown. If the send then fails the
 * user has no code *and* cannot ask for another — their retry is refused with
 * "Please wait before requesting another code" for a full cooldown. Discarding
 * the undelivered code keeps the failure to a single honest error the user can
 * act on immediately.
 */
async function deliverOtp(
  otp: OtpModuleService,
  otpId: string,
  phone: string,
  code: string
): Promise<void> {
  const client = createSmsIrClient()
  try {
    await client.sendVerify(phone, OTP_TEMPLATE_ID, [
      { name: OTP_PARAM_NAME, value: code },
    ])
  } catch (error) {
    await otp.discardOtp(otpId)
    throw error
  }
}


/**
 * The address a code is being requested from or guessed at, for the hourly
 * caps.
 *
 * The last `X-Forwarded-For` entry is the one the proxy in front wrote. The
 * entries before it are what the client sent, and a proxy that passes the header
 * through keeps them, so the first entry is whatever the client claims. A
 * server-side caller on the private network sends its visitor's address as the
 * only entry. One proxy hop is assumed.
 */
function clientAddress(req: MedusaRequest): string | null {
  const forwarded = req.headers["x-forwarded-for"]
  const last = (Array.isArray(forwarded) ? forwarded.join(",") : forwarded)
    ?.split(",")
    .pop()
    ?.trim()
  return last || req.ip || null
}

/**
 * Read a request body, or refuse it with a CODE the clients already understand.
 *
 * `Schema.parse()` throws a raw `ZodError`, which Medusa's error handler does
 * not recognise: the caller gets a **500** carrying an English sentence
 * ("Validation error: Too small: expected string to have >=8 characters"). In a
 * Persian panel that is both the wrong status and untranslatable copy — and it
 * is reachable, because the vendor login form never length-checks the code: a
 * producer who mistypes a 3-digit code hit a 500. Found probing production
 * right after this release went out.
 *
 * Which field failed decides the code, so each one maps to copy the panels
 * already have.
 */
function parseBodyOrRefuse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (result.success) {
    return result.data
  }

  const failed = new Set(
    result.error.issues.map((issue) => String(issue.path[0] ?? ""))
  )
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    failed.has("code") && !failed.has("phone") ? "INVALID_CODE" : "INVALID_PHONE"
  )
}

/** POST handler: generate an OTP and deliver it via sms.ir. Always 200 (never leaks whether the number exists). */
export function createRequestOtpHandler(actorType: ActorType) {
  return async (req: MedusaRequest, res: MedusaResponse): Promise<void> => {
    const { phone: rawPhone, mode } = parseBodyOrRefuse(
      RequestOtpSchema,
      req.body
    )
    const phone = normalizeIranPhone(rawPhone)
    assertIranMobile(phone)

    // Enforce login/register separation before spending an SMS.
    // - login checks the *login identity* exists (member phone / customer phone)
    // - register checks the number isn't *owned* (member phone or verified store phone)
    if (mode) {
      const exists =
        actorType === "member"
          ? mode === "register"
            ? await isPhoneTaken(req, phone)
            : // login: an account exists, OR a pending invite lets them join
              !!(await findMemberIdByPhone(req, phone)) ||
              (await findPendingInvitesByPhone(req, phone)).length > 0
          : !!(await findCustomerByPhone(
              req.scope.resolve<ICustomerModuleService>(Modules.CUSTOMER),
              phone
            ))
      if (mode === "login" && !exists) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          "PHONE_NOT_REGISTERED"
        )
      }
      if (mode === "register" && exists) {
        throw new MedusaError(
          MedusaError.Types.DUPLICATE_ERROR,
          "PHONE_ALREADY_REGISTERED"
        )
      }
    }

    const otp = req.scope.resolve<OtpModuleService>(MercurModules.OTP)
    const { id, code } = await otp.requestOtp({
      identifier: phone,
      actor_type: actorType,
      ip: clientAddress(req),
    })

    await deliverOtp(otp, id, phone, code)

    // The two clocks, so a client never hardcodes them — see `otpTiming`.
    // Leaks nothing about the number: they are the same constants for everyone.
    res.status(200).json({ success: true, ...otpTiming() })
  }
}

/** POST handler: verify an OTP and return a session token (find-or-create the auth identity). */
export function createVerifyOtpHandler(actorType: ActorType) {
  return async (req: MedusaRequest, res: MedusaResponse): Promise<void> => {
    const { phone: rawPhone, code } = parseBodyOrRefuse(
      VerifyOtpSchema,
      req.body
    )
    const phone = normalizeIranPhone(rawPhone)
    assertIranMobile(phone)

    const otp = req.scope.resolve<OtpModuleService>(MercurModules.OTP)
    await otp.verifyOtp({
      identifier: phone,
      actor_type: actorType,
      code,
      ip: clientAddress(req),
    })

    const authModule = req.scope.resolve<IAuthModuleService>(Modules.AUTH)

    const providerIdentities = await authModule.listProviderIdentities(
      { provider: PHONE_OTP_PROVIDER, entity_id: phone },
      { relations: ["auth_identity"], take: 1 }
    )

    const existingAuthIdentityId = providerIdentities[0]?.auth_identity_id

    let authIdentity: AuthIdentityDTO
    if (existingAuthIdentityId) {
      authIdentity = await authModule.retrieveAuthIdentity(
        existingAuthIdentityId,
        { relations: ["provider_identities"] }
      )
    } else {
      authIdentity = await authModule.createAuthIdentities({
        provider_identities: [
          { provider: PHONE_OTP_PROVIDER, entity_id: phone },
        ],
      })
    }

    if (!authIdentity?.id) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "Could not resolve an auth identity for the verified phone number."
      )
    }

    if (actorType === "customer") {
      // Customers have no onboarding step: create (or reuse) the customer here.
      authIdentity = await ensureCustomerForAuthIdentity(req, authIdentity, phone)
    } else {
      // Pending invites are accepted on EVERY verification, for anyone.
      //
      // These two concerns are independent, and making them exclusive is what
      // broke OTP-native invites for the people most likely to receive one.
      // Acceptance used to sit in the `else` of "does this phone already have a
      // member?", inside a branch that itself only ran while the auth identity
      // had no `member_id` yet. So an invite was honoured for exactly one kind
      // of recipient: a phone with no member that had also never signed in.
      //
      // Everyone else — a producer invited to a second store, a colleague who
      // already sells somewhere, an operator taking a seat on a store they are
      // helping set up — got an SMS saying they had been invited, signed in,
      // and landed exactly where they started. The invite stayed pending until
      // it expired, silently, and the token route led to a page that asks for
      // an email and a password this marketplace does not issue.
      //
      // `acceptInvitesByPhone` finds or creates the member and skips a seat
      // that already exists, so running it unconditionally is safe and
      // idempotent.
      const invites = await findPendingInvitesByPhone(req, phone)
      if (invites.length) {
        await acceptInvitesByPhone(req, phone, invites)
      }
    }

    if (actorType !== "customer" && !authIdentity.app_metadata?.member_id) {
      // Link an existing member whose login phone matches, so phone login
      // reaches their existing seller(s) — including one just joined above.
      // If there is none, they go through onboarding.
      const memberId = await findMemberIdByPhone(req, phone)
      if (memberId) {
        await authModule.updateAuthIdentities({
          id: authIdentity.id,
          app_metadata: {
            ...(authIdentity.app_metadata ?? {}),
            member_id: memberId,
          },
        })
        authIdentity = await authModule.retrieveAuthIdentity(authIdentity.id, {
          relations: ["provider_identities"],
        })
      }
    }

    const token = await mintSessionToken(req, authIdentity, actorType)
    res.status(200).json({ token })
  }
}

export const SellerPhoneVerifySchema = z.object({
  code: z.string().min(4).max(10),
})

/** Resolve the current seller + its (validated) phone for the store-phone flow. */
async function resolveSellerPhoneContext(req: MedusaRequest): Promise<{
  sellerModule: SellerServiceLike
  sellerId: string
  memberId: string | undefined
  seller: { id: string; phone?: string | null; phone_verified_at?: Date | null }
  phone: string
}> {
  const sellerContext = (req as AuthenticatedMedusaRequest).seller_context
  const sellerId = sellerContext?.seller_id
  if (!sellerId) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "No seller selected for this request."
    )
  }

  const sellerModule = req.scope.resolve<SellerServiceLike>(
    MercurModules.SELLER
  )
  const seller = await sellerModule.retrieveSeller(sellerId)
  if (!seller.phone) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "PHONE_NOT_SET")
  }
  const phone = normalizeIranPhone(seller.phone)
  assertIranMobile(phone)

  return {
    sellerModule,
    sellerId,
    memberId: sellerContext?.seller_member?.member_id,
    seller,
    phone,
  }
}

/**
 * POST /vendor/sellers/me/phone/request-otp — start verification of the selected
 * store's phone. Auto-verifies (no SMS) when the store phone is the owner's own
 * verified login phone; errors if the number is already owned by another account.
 */
export function createSellerPhoneRequestOtpHandler() {
  return async (req: MedusaRequest, res: MedusaResponse): Promise<void> => {
    const { sellerModule, sellerId, memberId, seller, phone } =
      await resolveSellerPhoneContext(req)

    if (seller.phone_verified_at) {
      res.status(200).json({ verified: true })
      return
    }

    // Auto-verify when the store phone is the owner's own login phone (already
    // OTP-proven at registration) — no second code needed.
    if (memberId) {
      const [member] = await sellerModule.listMembers({ id: [memberId] })
      if (member?.phone && normalizeIranPhone(member.phone) === phone) {
        await sellerModule.updateSellers({
          id: sellerId,
          phone_verified_at: new Date(),
        })
        res.status(200).json({ verified: true })
        return
      }
    }

    // Owned by someone else (a member's login phone, or another store's verified
    // phone) — refuse before spending an SMS.
    if (await isPhoneTaken(req, phone)) {
      throw new MedusaError(
        MedusaError.Types.DUPLICATE_ERROR,
        "PHONE_ALREADY_REGISTERED"
      )
    }

    const otp = req.scope.resolve<OtpModuleService>(MercurModules.OTP)
    const { id, code } = await otp.requestOtp({
      identifier: phone,
      actor_type: SELLER_PHONE_ACTOR,
      ip: clientAddress(req),
    })

    await deliverOtp(otp, id, phone, code)

    // The two clocks, so a client never hardcodes them — see `otpTiming`.
    // Leaks nothing about the number: they are the same constants for everyone.
    res.status(200).json({ success: true, ...otpTiming() })
  }
}

/**
 * POST /vendor/sellers/me/phone/verify-otp — confirm the store phone with the
 * code. Re-checks ownership (race: another account may have verified the same
 * number meanwhile) before marking the store phone verified.
 */
export function createSellerPhoneVerifyOtpHandler() {
  return async (req: MedusaRequest, res: MedusaResponse): Promise<void> => {
    const { code } = parseBodyOrRefuse(SellerPhoneVerifySchema, req.body)
    const { sellerModule, sellerId, phone } =
      await resolveSellerPhoneContext(req)

    const otp = req.scope.resolve<OtpModuleService>(MercurModules.OTP)
    await otp.verifyOtp({
      identifier: phone,
      actor_type: SELLER_PHONE_ACTOR,
      code,
      ip: clientAddress(req),
    })

    if (await isPhoneTaken(req, phone)) {
      throw new MedusaError(
        MedusaError.Types.DUPLICATE_ERROR,
        "PHONE_ALREADY_REGISTERED"
      )
    }

    await sellerModule.updateSellers({
      id: sellerId,
      phone_verified_at: new Date(),
    })

    res.status(200).json({ verified: true })
  }
}
