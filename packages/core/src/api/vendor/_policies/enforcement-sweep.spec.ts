import { readFileSync, readdirSync, statSync } from "fs"
import { join, relative } from "path"
import { PermissionRequirement } from "@mercurjs/types"
import { describe, expect, it } from "vitest"

import { REQUIRED_PERMISSION } from "../../utils/permissions-middleware"
import { vendorMiddlewares } from "../middlewares"

const VENDOR_API_DIR = join(__dirname, "..")

function walk(dir: string, name: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full, name))
    else if (entry === name) out.push(full)
  }
  return out
}

function urlFor(file: string): string {
  const parts = relative(VENDOR_API_DIR, file)
    .split("/")
    .slice(0, -1)
    .map((p) => (p.startsWith("[") && p.endsWith("]") ? `sample_${p.slice(1, -1)}` : p))
  return "/vendor" + (parts.length ? "/" + parts.join("/") : "")
}

function httpMethods(src: string): string[] {
  const found = new Set<string>()
  for (const re of [
    /export\s+(?:async\s+)?function\s+(GET|POST|DELETE|PUT|PATCH)\b/g,
    /export\s+const\s+(GET|POST|DELETE|PUT|PATCH)\b/g,
  ]) {
    for (const m of src.matchAll(re)) found.add(m[1])
  }
  return [...found].sort()
}

function covers(matcher: string | RegExp, url: string): boolean {
  if (matcher instanceof RegExp) {
    return matcher.test(url)
  }
  const rx = new RegExp(
    "^" +
      matcher
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/:[A-Za-z_]\w*/g, "[^/]+") +
      "$"
  )
  return rx.test(url)
}

const requires = (middleware: unknown) =>
  !!(middleware as Record<symbol, PermissionRequirement | undefined>)[REQUIRED_PERMISSION]

// Routes a seat reaches without a store permission, each on purpose:
// the store list and store creation come before any seat (onboarding), an
// invite is accepted before the member has one, a member's own profile is
// theirs whatever their role, and every seat uploads its own profile photo
// (the route that saves an image decides what it may be attached to).
const SEAT_FREE = [
  "GET /vendor/members/me",
  "GET /vendor/sellers",
  "GET /vendor/stores",
  "POST /vendor/members/invites/accept",
  "POST /vendor/members/me",
  "POST /vendor/sellers",
  "POST /vendor/uploads",
]

describe("every vendor route is guarded by a permission", () => {
  const routes = walk(VENDOR_API_DIR, "route.ts")
    .map((file) => ({ file, src: readFileSync(file, "utf8") }))
    .filter(({ src }) => !/export\s+const\s+AUTHENTICATE\s*=\s*false/.test(src))
    .map(({ file, src }) => ({ url: urlFor(file), methods: httpMethods(src) }))

  const guarded = vendorMiddlewares.filter((entry) =>
    (entry.middlewares ?? []).some(requires)
  )

  const isGuarded = (url: string, method: string) =>
    guarded.some(
      (entry) =>
        (!entry.method || [entry.method].flat().includes(method as never)) &&
        covers(entry.matcher as string | RegExp, url)
    )

  it("finds routes and declarations (guards the sweep itself)", () => {
    expect(routes.length).toBeGreaterThan(100)
    expect(guarded.length).toBeGreaterThan(100)
  })

  it("leaves no vendor route without a permission but the seat-free ones", () => {
    const unguarded = routes
      .flatMap((r) => r.methods.filter((m) => !isGuarded(r.url, m)).map((m) => `${m} ${r.url}`))
      .sort()

    expect(unguarded).toEqual(SEAT_FREE)
  })
})
