import fs from "fs"
import os from "os"
import path from "path"
import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework"
import { describe, expect, it, vi } from "vitest"

import { scanUnauthenticatedRoutes, unlessBaseUrl } from "../utils"
import { sellerlessRoutes, vendorMiddlewares } from "./middlewares"

/**
 * Express routes a path case-insensitively and with or without a trailing
 * slash, while these patterns were case-sensitive and slash-exact. So
 * `GET /VENDOR/SELLERS` reached the store list through the seat check, and the
 * list's bank details were judged by the selected store's role (R2-36).
 */
const skipsSeatCheck = async (baseUrl: string) => {
  const seatCheck = vi.fn()
  const next = vi.fn() as unknown as MedusaNextFunction
  await unlessBaseUrl(sellerlessRoutes, seatCheck)(
    { baseUrl, method: "GET" } as unknown as MedusaRequest,
    {} as MedusaResponse,
    next
  )
  return seatCheck.mock.calls.length === 0
}

describe("sellerless vendor routes", () => {
  it.each([
    "/vendor/sellers",
    "/VENDOR/SELLERS",
    "/vendor/sellers/",
    "/Vendor/Sellers/",
    "/VENDOR/SELLERS/SELECT",
    "/vendor/stores/",
    "/VENDOR/STORES",
    "/VENDOR/FEATURE-FLAGS",
    "/Vendor/Members/Invites/Accept/",
    "/VENDOR/AUTH/PHONE/VERIFY-OTP",
  ])("skips the seat check on %s", async (baseUrl) => {
    expect(await skipsSeatCheck(baseUrl)).toBe(true)
  })

  it.each([
    "/vendor/sellers/me",
    "/VENDOR/SELLERS/ME",
    "/vendor/sellers/sel_123",
    "/vendor/sellersx",
    "/vendor/stores/sel_123",
  ])("keeps the seat check on %s", async (baseUrl) => {
    expect(await skipsSeatCheck(baseUrl)).toBe(false)
  })

  it("matches a route marked AUTHENTICATE = false on every spelling Express routes to it", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sellerless-"))
    try {
      const dir = path.join(root, "src", "api", "vendor", "open-thing", "[id]")
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(
        path.join(dir, "route.ts"),
        "export const AUTHENTICATE = false\n"
      )

      const [pattern] = scanUnauthenticatedRoutes(root)

      for (const spelling of [
        "/vendor/open-thing/x",
        "/VENDOR/OPEN-THING/x",
        "/vendor/open-thing/x/",
      ]) {
        expect(pattern.test(spelling)).toBe(true)
      }
      expect(pattern.test("/vendor/open-thing/x/y")).toBe(false)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it("declares no route policy on a sellerless route", () => {
    // No seat check runs there, so the request carries whatever roles the
    // session holds, and a session saved by core .45 or older holds another
    // store's. A policy here would be judged by them.
    const sellerless = vendorMiddlewares.filter(
      (route) =>
        typeof route.matcher === "string" &&
        sellerlessRoutes.some((pattern) =>
          pattern.test((route.matcher as string).replace(/:[^/]+/g, "x"))
        )
    )

    expect(sellerless.length).toBeGreaterThan(3)
    expect(sellerless.filter((route) => route.policies?.length)).toEqual([])
  })
})
