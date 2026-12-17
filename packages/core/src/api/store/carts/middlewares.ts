import {
    validateAndTransformBody,
    validateAndTransformQuery,
} from "@medusajs/framework/http"
import { MiddlewareRoute } from "@medusajs/medusa"
import { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORIGINAL_MIDDLEWARES } from "../../../utils/disable-medusa-middlewares"
import { storeCompleteCartQueryConfig } from "./[id]/complete/query-config"
import { StoreCompleteCartParams } from "./[id]/complete/validators"
import { StoreAddCartLineItem } from "./[id]/line-items/validators"
import { StoreGetCartsCart } from "@medusajs/medusa/api/store/carts/validators"
import { retrieveTransformQueryConfig } from "@medusajs/medusa/api/store/carts/query-config"

const OVERRIDDEN_ROUTES = new Set([
    "POST /store/carts/:id/complete",
    "POST /store/carts/:id/line-items",
])

// `disableMedusaMiddlewares` has already wholesale-emptied Medusa's cart
// middleware array — read the snapshot it captured and keep every route
// Mercur doesn't override so non-overridden cart routes (POST /store/carts,
// POST /store/carts/:id/promotions, etc.) still get Medusa's validators.
const capturedBase = (ORIGINAL_MIDDLEWARES[
    "dist/api/store/carts/middlewares.js"
] ?? []) as MiddlewareRoute[]

const baseCartsMiddlewares = capturedBase.filter((route) => {
    const methods = Array.isArray(route.method)
        ? route.method
        : route.method
        ? [route.method]
        : []
    return !methods.some((method) =>
        OVERRIDDEN_ROUTES.has(`${method} ${route.matcher}`)
    )
})

// An empty currency_code passes Medusa's validator and is stored as is, which
// later fails every price calculation; the region's currency has to win.
const dropEmptyCurrencyCode = (
    req: MedusaRequest<{ currency_code?: unknown }>,
    _res: MedusaResponse,
    next: MedusaNextFunction
) => {
    if (req.body && typeof req.body === "object" && req.body.currency_code === "") {
        delete req.body.currency_code
    }
    next()
}

// Medusa's store cart query config silently drops requested fields outside its
// allowlist, so line-item offers (and their seller) never reach the storefront.
const allowLineItemOffers = (
    req: MedusaRequest,
    _res: MedusaResponse,
    next: MedusaNextFunction
) => {
    req.allowed.push("items.offer", "items.offer.seller")
    next()
}

// A refresh prices a line by its metadata.offer_id (the line-offer-price
// patch), and Medusa's line update replaces the metadata with the client's: a
// buyer could name a cheaper offer of the same variant. The line's own offer
// is written back over whatever the client sent.
const keepLineOffer = async (
    req: MedusaRequest,
    _res: MedusaResponse,
    next: MedusaNextFunction
) => {
    try {
        const bodies = [req.body, req.validatedBody].filter(
            (body): body is { metadata?: Record<string, unknown> | null } =>
                !!body && typeof body === "object" && "metadata" in body
        )
        if (bodies.length) {
            const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
            const { data: rows } = await query.graph({
                entity: "line_item",
                fields: ["offer.id", "metadata"],
                filters: { id: req.params.line_id },
            })
            const line = rows[0] as
                | {
                      offer?: { id?: string } | null
                      metadata?: Record<string, unknown> | null
                  }
                | undefined
            const offerId = line?.offer?.id ?? line?.metadata?.offer_id
            for (const body of offerId ? bodies : []) {
                body.metadata = { ...(body.metadata ?? {}), offer_id: offerId }
            }
        }
        next()
    } catch (e) {
        next(e)
    }
}

export const storeCartsMiddlewares: MiddlewareRoute[] = [
    {
        matcher: "/store/carts*",
        middlewares: [allowLineItemOffers],
    },
    {
        method: ["POST"],
        matcher: "/store/carts",
        middlewares: [dropEmptyCurrencyCode],
    },
    ...baseCartsMiddlewares,
    {
        method: ["POST"],
        matcher: "/store/carts/:id/complete",
        middlewares: [
            validateAndTransformQuery(
                StoreCompleteCartParams,
                storeCompleteCartQueryConfig
            ),
        ],
    },
    {
        method: ["POST"],
        matcher: "/store/carts/:id/line-items",
        middlewares: [
            validateAndTransformBody(StoreAddCartLineItem),
            validateAndTransformQuery(
                StoreGetCartsCart,
                retrieveTransformQueryConfig
            ),
        ],
    },
    {
        method: ["POST"],
        matcher: "/store/carts/:id/line-items/:line_id",
        middlewares: [keepLineOffer],
    },
]
