import fs from "fs"
import i18n from "i18next"
import path from "path"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { PermissionsProvider } from "@mercurjs/dashboard-shared"

import fa from "../../../../../i18n/translations/fa.json"

const documents = vi.hoisted(() => ({ useStoreDocuments: vi.fn() }))

vi.mock("@hooks/api", () => documents)
// Vite's virtual module, which dashboard-shared reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))
// The menu links into the router; the section is rendered on its own here,
// and the stand-in shows what its action asks.
vi.mock("@components/common/action-menu", () => ({
  ActionMenu: ({
    groups,
  }: {
    groups: { actions: { permission?: string }[] }[]
  }) => <span>{`action-menu asks ${groups[0].actions[0].permission}`}</span>,
}))

import { StoreDocumentsSection } from "../store-documents-section"

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: "fa",
    resources: { fa: { translation: fa } },
    interpolation: { escapeValue: false },
  })
})

// No map is what the panel holds when nothing is enforced: every check passes.
const render = (permissions: Record<string, "view" | "edit"> | null = null) =>
  renderToStaticMarkup(
    <PermissionsProvider permissions={permissions}>
      <StoreDocumentsSection
        seller={{ professional_details: null } as never}
      />
    </PermissionsProvider>
  )

/**
 * A seat the host refuses on `GET /vendor/store-documents` (403) used to read
 * «ثبت نشده» for both documents: the answer to a question it was not allowed
 * to ask, shown as a fact about the store.
 */
describe("StoreDocumentsSection", () => {
  it("tells a refused seat it has no access", () => {
    documents.useStoreDocuments.mockReturnValue({
      store_documents: undefined,
      // What `fetchQuery` throws: a plain Error carrying the status.
      error: Object.assign(new Error(fa.apiErrors.forbidden), { status: 403 }),
    })

    const html = render()

    // The panel's shared no-access state, as every other refused section shows.
    expect(html).toContain('data-testid="section-no-access"')
    expect(html).toContain(fa.permissions.noAccess)
    expect(html).not.toContain(fa.store.documents.notProvided)
  })

  it("still says «ثبت نشده» to a seat that was allowed to ask", () => {
    documents.useStoreDocuments.mockReturnValue({
      store_documents: {},
      error: null,
    })

    const html = render({ store: "edit" })

    expect(documents.useStoreDocuments).toHaveBeenLastCalledWith({
      enabled: true,
    })
    expect(html).toContain(fa.store.documents.notProvided)
    expect(html).not.toContain(fa.permissions.noAccess)
  })

  // The host asks `store:edit` on every verb, and every seat holds store:view:
  // asking anyway left one refused request in the browser console.
  it("does not ask for a seat without store:edit, and tells it it has no access", () => {
    documents.useStoreDocuments.mockReturnValue({
      store_documents: undefined,
      error: null,
    })

    const html = render({ store: "view" })

    expect(documents.useStoreDocuments).toHaveBeenLastCalledWith({
      enabled: false,
    })
    expect(html).toContain('data-testid="section-no-access"')
    expect(html).not.toContain(fa.store.documents.notProvided)
  })

  // The host asks `store:edit` on every verb of the route. Like every other
  // store setting, the action and its form route declare it, so a seat without
  // it gets a disabled action and the access-denied page, before any request.
  it("asks store:edit for the upload, on the action and on its route", () => {
    documents.useStoreDocuments.mockReturnValue({
      store_documents: {},
      error: null,
    })
    const routeMap = fs.readFileSync(
      path.resolve(__dirname, "../../../../../get-route-map.tsx"),
      "utf-8"
    )

    expect(render()).toContain("action-menu asks store:edit")
    expect(routeMap).toMatch(
      /path: "documents",\s*handle: \{ permissions: "store:edit" \}/
    )
  })
})
