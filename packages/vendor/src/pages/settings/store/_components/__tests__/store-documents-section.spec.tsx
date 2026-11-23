import i18n from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import fa from "../../../../../i18n/translations/fa.json"

const documents = vi.hoisted(() => ({ useStoreDocuments: vi.fn() }))

vi.mock("@hooks/api", () => documents)
// Vite's virtual module, which dashboard-shared reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))
// The menu links into the router; the section is rendered on its own here.
vi.mock("@components/common/action-menu", () => ({
  ActionMenu: () => <span>action-menu</span>,
}))

import { StoreDocumentsSection } from "../store-documents-section"

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: "fa",
    resources: { fa: { translation: fa } },
    interpolation: { escapeValue: false },
  })
})

const render = () =>
  renderToStaticMarkup(
    <StoreDocumentsSection
      seller={{ professional_details: null } as never}
    />
  )

/**
 * A seat the host refuses on `GET /vendor/store-documents` (403) used to read
 * «ثبت نشده» for both documents: the answer to a question it was not allowed
 * to ask, shown as a fact about the store.
 */
describe("StoreDocumentsSection", () => {
  it("tells a refused seat it has no access, and offers no upload", () => {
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
    expect(html).not.toContain("action-menu")
  })

  it("still says «ثبت نشده» to a seat that was allowed to ask", () => {
    documents.useStoreDocuments.mockReturnValue({
      store_documents: {},
      error: null,
    })

    const html = render()

    expect(html).toContain(fa.store.documents.notProvided)
    expect(html).not.toContain(fa.permissions.noAccess)
    expect(html).toContain("action-menu")
  })
})
