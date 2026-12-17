import { readFileSync, readdirSync, statSync } from "fs"
import { join, relative } from "path"
import { PermissionRequirement } from "@mercurjs/types"
import { describe, expect, it } from "vitest"

import { REQUIRED_PERMISSION } from "../../utils/permissions-middleware"
import { matchCoreRoutePermission } from "../core-route-permissions"
import { adminMiddlewares } from "../middlewares"

const ADMIN_API_DIR = join(__dirname, "..")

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
  const parts = relative(ADMIN_API_DIR, file)
    .split("/")
    .slice(0, -1)
    .map((p) => (p.startsWith("[") && p.endsWith("]") ? `sample_${p.slice(1, -1)}` : p))
  return "/admin" + (parts.length ? "/" + parts.join("/") : "")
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

/**
 * Every admin route in this package is guarded.
 *
 * Counts ROUTE FILES, not middleware entries: a group with no
 * `middlewares.ts` at all gives an entry-based sweep nothing to fail on.
 *
 * Coverage may come from this package's own `requirePermission` or from the
 * core route map, and the test reads both from the real thing, the exported
 * `adminMiddlewares` and `matchCoreRoutePermission`, rather than from a list.
 */
describe("every admin route in this package is guarded", () => {
  const routes = walk(ADMIN_API_DIR, "route.ts")
    .map((file) => ({ file, src: readFileSync(file, "utf8") }))
    .filter(({ src }) => !/export\s+const\s+AUTHENTICATE\s*=\s*false/.test(src))
    .map(({ file, src }) => ({ url: urlFor(file), methods: httpMethods(src) }))

  const guarded = adminMiddlewares.filter((entry) =>
    (entry.middlewares ?? []).some(requires)
  )

  const isGuarded = (url: string, method: string) =>
    guarded.some(
      (entry) =>
        (!entry.method || [entry.method].flat().includes(method as never)) &&
        covers(entry.matcher as string | RegExp, url)
    ) || matchCoreRoutePermission(url, method) !== undefined

  it("finds routes and declarations (guards the sweep itself)", () => {
    expect(routes.length).toBeGreaterThan(50)
    expect(guarded.length).toBeGreaterThan(0)
  })

  it("leaves no admin route without a permission", () => {
    const unguarded = routes
      .flatMap((r) => r.methods.filter((m) => !isGuarded(r.url, m)).map((m) => `${m} ${r.url}`))
      .sort()

    expect(unguarded).toEqual([])
  })
})
