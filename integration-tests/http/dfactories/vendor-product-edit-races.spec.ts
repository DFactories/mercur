// The approval queue is ON in production; the shared test env turns it off.
process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IProductModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  MercurModules,
  ProductChangeActionType,
  ProductChangeStatus,
} from "@mercurjs/types"

import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(600_000)

type Answer = {
  status: number
  data: { product_change?: { id: string }; product_changes?: { id: string }[] }
}

const settle = (call: Promise<Answer>): Promise<Answer> =>
  call.catch((e: { response: Answer }) => e.response)

const after = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))

type PreviewAction = { action: string; details: { field?: string; value?: unknown } }

/**
 * Review, 2026-12-15: a store that set a queued value back while the operator
 * confirmed it was answered 2xx and the queued value went live; a save that met
 * a decline was declined unseen or refused as "just reviewed", and one that met
 * the store's own cancel was refused the same way; two first saves at the same
 * moment opened two requests. A store's saves and the operator's confirm and
 * decline and the store's cancel now take turns on a product.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("A store's saves and the operator's confirm take turns on a product", () => {
      let container: MedusaContainer
      let sellerHeaders: { headers: Record<string, string> }
      let sellerId: string

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, container)
        const res = await createSellerUser(container, {
          email: "race-seller@test.com",
          name: "Race Seller",
        })
        sellerHeaders = res.headers
        sellerId = res.seller.id
      })

      const published = async (title: string) => {
        const res = await api.post(
          `/vendor/products`,
          { title, status: "proposed", variants: [{ title: "Default" }] },
          sellerHeaders,
        )
        const id = res.data.product.id as string
        await api.post(`/admin/products/${id}/confirm`, {}, adminHeaders)
        return id
      }

      const confirm = (changeId: string) =>
        settle(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))

      const requested = async (id: string, field: string) => {
        const change = (
          await api.get(`/vendor/products/${id}/preview`, sellerHeaders)
        ).data.product_change
        return ((change?.actions ?? []) as PreviewAction[]).find(
          (a) => a.action === ProductChangeActionType.UPDATE && a.details.field === field,
        )?.details.value
      }

      it("opens one request when a store's first two saves arrive together", async () => {
        const requests = container.resolve(MercurModules.PRODUCT_EDIT) as {
          listProductChanges: (filters: object) => Promise<{ id: string }[]>
        }
        const open: number[] = []
        for (let run = 0; run < 3; run++) {
          const id = await published(`Together ${run}`)
          await Promise.all([
            api.post(`/vendor/products/${id}`, { title: `Title ${run}` }, sellerHeaders),
            api.post(`/vendor/products/${id}`, { subtitle: `Subtitle ${run}` }, sellerHeaders),
          ])
          const pending = await requests.listProductChanges({
            product_id: id,
            created_by: sellerId,
            status: ProductChangeStatus.PENDING,
          })
          open.push(pending.length)
        }

        expect(open).toEqual([1, 1, 1])
      })

      it("keeps a take-back the operator's confirm overlaps, live or queued", async () => {
        const liveTitle = async (id: string) =>
          (await api.get(`/vendor/products/${id}`, sellerHeaders)).data.product
            .title as string

        const lost: number[] = []
        for (let offset = -15; offset <= 25; offset++) {
          const id = await published(`Overlap n${offset + 100}`)
          const live = await liveTitle(id)
          const queued = await api.post(
            `/vendor/products/${id}`,
            { title: `Queued ${offset}` },
            sellerHeaders,
          )
          const [back] = await Promise.all([
            after(offset).then(() =>
              settle(api.post(`/vendor/products/${id}`, { title: live }, sellerHeaders)),
            ),
            after(-offset).then(() => confirm(queued.data.product_change.id)),
          ])
          if (
            back.status < 300 &&
            (await liveTitle(id)) !== live &&
            (await requested(id, "title")) !== live
          ) {
            lost.push(offset)
          }
        }

        expect(lost).toEqual([])
      })

      it("keeps a save the operator's decline overlaps, queued for review", async () => {
        const lost: number[] = []
        for (let offset = -10; offset <= 20; offset++) {
          const id = await published(`Decline overlap n${offset + 100}`)
          const queued = await api.post(
            `/vendor/products/${id}`,
            { title: `Queued ${offset}` },
            sellerHeaders,
          )
          const { revision } = (
            await api.get(`/admin/products/${id}/preview`, adminHeaders)
          ).data
          const [save] = await Promise.all([
            after(offset).then(() =>
              settle(
                api.post(
                  `/vendor/products/${id}`,
                  { subtitle: `Saved ${offset}` },
                  sellerHeaders,
                ),
              ),
            ),
            // A build without the field answers no revision; its decline is
            // sent bare.
            after(-offset).then(() =>
              settle(
                api.post(
                  `/admin/product-changes/${queued.data.product_change.id}/reject`,
                  revision === undefined ? {} : { revision },
                  adminHeaders,
                ),
              ),
            ),
          ])
          if (
            save.status >= 300 ||
            (await requested(id, "subtitle")) !== `Saved ${offset}`
          ) {
            lost.push(offset)
          }
        }

        expect(lost).toEqual([])
      })

      it("takes every save its own store's cancel overlaps", async () => {
        const refused: number[] = []
        for (let offset = -10; offset <= 20; offset++) {
          const id = await published(`Cancel overlap n${offset + 100}`)
          await api.post(
            `/vendor/products/${id}`,
            { title: `Queued ${offset}` },
            sellerHeaders,
          )
          const [save] = await Promise.all([
            after(offset).then(() =>
              settle(
                api.post(
                  `/vendor/products/${id}`,
                  { subtitle: `Saved ${offset}` },
                  sellerHeaders,
                ),
              ),
            ),
            after(-offset).then(() =>
              settle(api.post(`/vendor/products/${id}/cancel`, {}, sellerHeaders)),
            ),
          ])
          if (save.status >= 300) {
            refused.push(offset)
          }
        }

        expect(refused).toEqual([])
      })

      it("keeps a category take-back the operator's confirm overlaps, live or queued", async () => {
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        const [here, there] = await products.createProductCategories([
          { name: "Race here", is_active: true },
          { name: "Race there", is_active: true },
        ])
        const liveCategories = async (id: string) => {
          const {
            data: [product],
          } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "product",
            fields: ["categories.id"],
            filters: { id },
          })
          return ((product as { categories?: { id: string }[] }).categories ?? []).map(
            (category) => category.id,
          )
        }

        const lost: number[] = []
        for (let offset = -10; offset <= 20; offset++) {
          const id = await published(`Category overlap n${offset + 100}`)
          await api.post(
            `/admin/product-categories/${here.id}/products`,
            { add: [id] },
            adminHeaders,
          )
          const queued = await api.post(
            `/vendor/product-categories/${there.id}/products`,
            { add: [id] },
            sellerHeaders,
          )
          const [back] = await Promise.all([
            after(offset).then(() =>
              settle(
                api.post(
                  `/vendor/product-categories/${here.id}/products`,
                  { add: [id] },
                  sellerHeaders,
                ),
              ),
            ),
            after(-offset).then(() => confirm(queued.data.product_changes[0].id)),
          ])
          const queuedCategories = ((await requested(id, "categories")) ?? []) as {
            id: string
          }[]
          if (
            back.status < 300 &&
            !(await liveCategories(id)).includes(here.id) &&
            !queuedCategories.some((category) => category.id === here.id)
          ) {
            lost.push(offset)
          }
        }

        expect(lost).toEqual([])
      })

      it("keeps both of a store's link calls that overlap on a product", async () => {
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        const [from, to] = await products.createProductCategories([
          { name: "Pair from", is_active: true },
          { name: "Pair to", is_active: true },
        ])

        const lost: number[] = []
        for (let offset = -10; offset <= 20; offset++) {
          const id = await published(`Link pair n${offset + 100}`)
          await api.post(
            `/admin/product-categories/${from.id}/products`,
            { add: [id] },
            adminHeaders,
          )
          await Promise.all([
            after(offset).then(() =>
              settle(
                api.post(
                  `/vendor/product-categories/${to.id}/products`,
                  { add: [id] },
                  sellerHeaders,
                ),
              ),
            ),
            after(-offset).then(() =>
              settle(
                api.post(
                  `/vendor/product-categories/${from.id}/products`,
                  { remove: [id] },
                  sellerHeaders,
                ),
              ),
            ),
          ])
          // In either order the product moves to `to` alone.
          const queued = ((await requested(id, "categories")) ?? []) as { id: string }[]
          if (queued.map((category) => category.id).join() !== to.id) {
            lost.push(offset)
          }
        }

        expect(lost).toEqual([])
      })

      it("works out a link the store changes during a confirm from the product as confirmed", async () => {
        // The confirm marks the request confirmed before it moves the product:
        // holding the product's rows keeps it there while the store's call reads.
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as {
          transaction: () => Promise<{
            raw: (sql: string, bindings: string[]) => Promise<unknown>
            commit: () => Promise<void>
          }>
        }
        const requests = container.resolve(MercurModules.PRODUCT_EDIT) as {
          listProductChanges: (filters: object) => Promise<{ status: string }[]>
        }
        const [categoryHere, categoryThere] = await products.createProductCategories([
          { name: "Window here", is_active: true },
          { name: "Window there", is_active: true },
        ])
        const [collectionHere, collectionThere] = await products.createProductCollections([
          { title: "Window here", handle: "window-here" },
          { title: "Window there", handle: "window-there" },
        ])
        const targets = {
          categories: {
            here: categoryHere.id,
            there: categoryThere.id,
            path: (target: string) => `product-categories/${target}/products`,
          },
          collection_id: {
            here: collectionHere.id,
            there: collectionThere.id,
            path: (target: string) => `collections/${target}/products`,
          },
        }
        const named = (value: unknown, field: keyof typeof targets): unknown =>
          Array.isArray(value)
            ? value.map((v) => named(typeof v === "string" ? v : (v as { id: string }).id, field))
            : value === targets[field].here
              ? "here"
              : value === targets[field].there
                ? "there"
                : value
        const live = async (id: string, field: keyof typeof targets) => {
          const {
            data: [product],
          } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "product",
            fields: ["collection_id", "categories.id"],
            filters: { id },
          })
          const { collection_id, categories } = product as {
            collection_id: string | null
            categories?: { id: string }[]
          }
          return named(field === "categories" ? categories ?? [] : collection_id, field)
        }

        const seen: Record<string, unknown> = {}
        for (const field of ["categories", "collection_id"] as const) {
          for (const from of ["here", "there"] as const) {
            const { here, there, path } = targets[field]
            const id = await published(`Window ${field} ${from}`)
            await api.post(`/admin/${path(here)}`, { add: [id] }, adminHeaders)
            const moved = await api.post(
              `/vendor/${path(there)}`,
              { add: [id] },
              sellerHeaders,
            )
            const changeId = moved.data.product_changes[0].id as string

            const hold = await db.transaction()
            await hold.raw(`select id from product where id = ? for update`, [id])
            await hold.raw(
              `select product_id from product_category_product where product_id = ? for update`,
              [id],
            )
            const confirmed = confirm(changeId)
            await after(1500)
            const [change] = await requests.listProductChanges({ id: changeId })
            const window = { status: change.status, live: await live(id, field) }
            const call = settle(
              api.post(
                `/vendor/${path(targets[field][from])}`,
                { remove: [id] },
                sellerHeaders,
              ),
            )
            await after(1500)
            await hold.commit()
            await Promise.all([confirmed, call])

            seen[`${field} off ${from}`] = {
              window,
              live: await live(id, field),
              requested: named(await requested(id, field), field),
            }
          }
        }

        // What the same call gives right after the confirm.
        expect(seen).toEqual({
          "categories off here": {
            window: { status: "confirmed", live: ["here"] },
            live: ["there"],
            requested: undefined,
          },
          "categories off there": {
            window: { status: "confirmed", live: ["here"] },
            live: ["there"],
            requested: [],
          },
          "collection_id off here": {
            window: { status: "confirmed", live: "here" },
            live: "there",
            requested: undefined,
          },
          "collection_id off there": {
            window: { status: "confirmed", live: "here" },
            live: "there",
            requested: null,
          },
        })
      })
    })
  },
})
