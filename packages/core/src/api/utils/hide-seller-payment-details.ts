import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"

import { satisfiesRight } from "../../permissions"

/**
 * Keep a producer's bank details out of a response the caller may not read.
 *
 * `seller_payment_details` was split out of `seller` so that filling in a
 * store's profile and changing where its money goes could be different
 * grants — but only on the WRITE side. Reading stayed inside `seller:read`
 * and inside being a member at all, while three query configs select the
 * relation by default:
 *
 *   admin  `adminSellerFields`                  `*payment_details`
 *   vendor `retrieveVendorSellerQueryConfig`    `*payment_details`
 *   vendor `retrieveVendorMemberMeQueryConfig`  `seller.payment_details.*`
 *
 * So every admin role that could open the store list read every producer's
 * IBAN, and every member of a store read that store's — a Support or
 * Inventory seat included, and the assisted-onboarding operator whose entire
 * definition is that money is not their business.
 *
 * This drops the field from `req.queryConfig.fields` rather than scrubbing the
 * response, so the value is never read out of the database at all.
 *
 * The question is `seller_payment_details:view` on the permissions the
 * resolver gave the request. An owner holds every permission, so an owner is
 * never filtered out of their own bank details.
 */
const FIELD = "payment_details"

/**
 * Any dotted path with a `payment_details` SEGMENT — `payment_details`,
 * `payment_details.iban`, `*payment_details`, `seller.payment_details.*`.
 *
 * Matched by segment rather than by prefix so a future `payment_details_note`
 * is not swept up, and so the nested vendor shape is not missed.
 */
const isPaymentDetailField = (field: string): boolean =>
  field
    .replace(/^[+]/, "")
    .split(".")
    .some((segment) => segment.replace(/^\*/, "") === FIELD)

export const hideSellerPaymentDetails = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const fields = req.queryConfig?.fields
  if (!fields?.length) {
    return next()
  }

  // Fails closed: a request whose permissions were never resolved (a route
  // reached before a store is selected) holds nothing.
  if (
    req.permissions_enforced &&
    satisfiesRight(req.permissions?.seller_payment_details, "view")
  ) {
    return next()
  }

  req.queryConfig.fields = fields.filter((field) => !isPaymentDetailField(field))

  return next()
}

/** Append the guard to every entry, so a route added later is covered too. */
export const withHiddenPaymentDetails = (
  routes: MiddlewareRoute[]
): MiddlewareRoute[] =>
  routes.map((route) => ({
    ...route,
    middlewares: [...(route.middlewares ?? []), hideSellerPaymentDetails],
  }))
