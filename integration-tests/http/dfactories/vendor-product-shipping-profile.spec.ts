import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"
import {
  assignProductsToSeller,
  createVendorProduct,
} from "../../helpers/create-product"
import { createShippingProfile } from "../../helpers/create-shipping-profile"

/**
 * AUD-U05 (owner, 2026-11-22): shipping profiles are the operator's; a producer
 * only reads them and PICKS one for a product of its own store.
 *
 * The product's «پیکربندی ارسال» drawer saved through `POST /vendor/products/:id`
 * with a `shipping_profile_id` the strict vendor validator did not know, so
 * every save answered 400. The operator's twin drawer did the same against
 * `POST /admin/products/:id`.
 *
 * A pick moves the product the way Medusa's own admin path does: the old
 * `product_shipping_profile` row is dismissed (soft-deleted) and the new one
 * created, so exactly one row is live.
 */

jest.setTimeout(120000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Product shipping profile — a producer picks one of the operator's", () => {
      let container: MedusaContainer
      let seller: { id: string }
      let sellerHeaders: any
      let other: { id: string }
      let otherHeaders: any
      let bulk: { id: string }
      let fragile: { id: string }
      let productId: string

      /** The profiles a product sits on: live link rows only. */
      const liveProfiles = async (id: string): Promise<string[]> => {
        const { rows } = await dbConnection.raw(
          `select shipping_profile_id from product_shipping_profile
            where product_id = ? and deleted_at is null`,
          [id]
        )
        return rows.map((row: { shipping_profile_id: string }) => row.shipping_profile_id)
      }

      const refusal = (request: Promise<unknown>) =>
        request.then(
          () => {
            throw new Error("expected the request to be refused")
          },
          (e: { response: { status: number; data: { message: string } } }) =>
            e.response
        )

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)

        const own = await createSellerUser(container, {
          email: "profile-picker@test.com",
          name: "Profile Picker",
        })
        seller = own.seller as { id: string }
        sellerHeaders = own.headers

        const otherStore = await createSellerUser(container, {
          email: "profile-other@test.com",
          name: "Profile Other",
        })
        other = otherStore.seller as { id: string }
        otherHeaders = otherStore.headers

        bulk = await createShippingProfile(container, { name: "Bulk" })
        fragile = await createShippingProfile(container, { name: "Fragile" })

        productId = (
          await createVendorProduct(api, sellerHeaders, { title: "Paper cup" })
        ).id

        // Where the product starts: on the operator's first profile, as its
        // first offer would have left it.
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.PRODUCT]: { product_id: productId },
          [Modules.FULFILLMENT]: { shipping_profile_id: bulk.id },
        })
      })

      it("moves its own product to the profile it picks, and back, with one live row", async () => {
        const picked = await api.post(
          `/vendor/products/${productId}`,
          { shipping_profile_id: fragile.id },
          sellerHeaders
        )
        expect(picked.status).toEqual(202)
        // Applied, not filed: no change request waits for an operator.
        expect(picked.data.product_change).toBeNull()
        expect(await liveProfiles(productId)).toEqual([fragile.id])

        const { data } = await api.get(
          `/vendor/products/${productId}?fields=*shipping_profile`,
          sellerHeaders
        )
        expect(data.product.shipping_profile.id).toEqual(fragile.id)

        // Back to the first one: its dismissed row comes back, still one live.
        await api.post(
          `/vendor/products/${productId}`,
          { shipping_profile_id: bulk.id },
          sellerHeaders
        )
        expect(await liveProfiles(productId)).toEqual([bulk.id])
      })

      it("refuses a profile that does not exist or was deleted, and leaves the product where it was", async () => {
        const unknown = await refusal(
          api.post(
            `/vendor/products/${productId}`,
            { shipping_profile_id: "sp_does_not_exist" },
            sellerHeaders
          )
        )
        expect(unknown.status).toEqual(404)
        // The panel turns this sentence into apiErrors.shipping.profileNotFound.
        expect(unknown.data.message).toEqual(
          "Shipping profile with id: sp_does_not_exist was not found"
        )

        const retired = await createShippingProfile(container, { name: "Retired" })
        await api.delete(`/admin/shipping-profiles/${retired.id}`, adminHeaders)

        const deleted = await refusal(
          api.post(
            `/vendor/products/${productId}`,
            { shipping_profile_id: retired.id },
            sellerHeaders
          )
        )
        expect(deleted.status).toEqual(404)
        expect(deleted.data.message).toEqual(
          `Shipping profile with id: ${retired.id} was not found`
        )

        expect(await liveProfiles(productId)).toEqual([bulk.id])
      })

      it("refuses another store's product even where it can read it, and takes one the operator made for it", async () => {
        const theirs = (
          await createVendorProduct(api, otherHeaders, { title: "Their cup" })
        ).id

        // Published and unrestricted: readable by every store, owned by one.
        const read = await api.get(`/vendor/products/${theirs}`, sellerHeaders)
        expect(read.status).toEqual(200)

        const refused = await refusal(
          api.post(
            `/vendor/products/${theirs}`,
            { shipping_profile_id: fragile.id },
            sellerHeaders
          )
        )
        expect(refused.status).toEqual(404)
        expect(await liveProfiles(theirs)).toEqual([])

        const madeForIt = (
          await api.post(
            `/admin/products`,
            { title: "Operator cup", status: "published" },
            adminHeaders
          )
        ).data.product.id
        await assignProductsToSeller(container, seller.id, [madeForIt])

        const taken = await api.post(
          `/vendor/products/${madeForIt}`,
          { shipping_profile_id: fragile.id },
          sellerHeaders
        )
        expect(taken.status).toEqual(202)
        expect(await liveProfiles(madeForIt)).toEqual([fragile.id])
      })

      it("refuses another store's product the operator lets it sell too; its maker still picks", async () => {
        const theirs = (
          await createVendorProduct(api, otherHeaders, { title: "Shared cup" })
        ).id
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.PRODUCT]: { product_id: theirs },
          [Modules.FULFILLMENT]: { shipping_profile_id: bulk.id },
        })
        // The operator's sellers pick in the admin product organisation drawer.
        await api.post(
          `/admin/products/${theirs}/sellers`,
          { add: [other.id, seller.id] },
          adminHeaders
        )

        const refused = await refusal(
          api.post(
            `/vendor/products/${theirs}`,
            { shipping_profile_id: fragile.id },
            sellerHeaders
          )
        )
        expect(refused.status).toEqual(404)
        expect(await liveProfiles(theirs)).toEqual([bulk.id])

        const picked = await api.post(
          `/vendor/products/${theirs}`,
          { shipping_profile_id: fragile.id },
          otherHeaders
        )
        expect(picked.status).toEqual(202)
        expect(await liveProfiles(theirs)).toEqual([fragile.id])
      })

      it("moves the product only once the rest of the same edit is taken", async () => {
        const first = await createVendorProduct(api, sellerHeaders, {
          title: "Draft cup",
          status: "draft",
        })
        const second = await createVendorProduct(api, sellerHeaders, {
          title: "Draft lid",
          status: "draft",
        })
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.PRODUCT]: { product_id: first.id },
          [Modules.FULFILLMENT]: { shipping_profile_id: bulk.id },
        })

        // A draft's edit is applied as it is made; another product's handle
        // fails it, and the pick sent with it must not have landed.
        const refused = await refusal(
          api.post(
            `/vendor/products/${first.id}`,
            { handle: second.handle, shipping_profile_id: fragile.id },
            sellerHeaders
          )
        )
        expect(refused.status).toBeGreaterThanOrEqual(400)
        expect(await liveProfiles(first.id)).toEqual([bulk.id])

        const both = await api.post(
          `/vendor/products/${first.id}`,
          { title: "Draft cup, boxed", shipping_profile_id: fragile.id },
          sellerHeaders
        )
        expect(both.status).toEqual(202)
        expect(both.data.product_change.id).toBeDefined()
        expect(await liveProfiles(first.id)).toEqual([fragile.id])
      })

      it("never clears the profile", async () => {
        for (const empty of [null, ""]) {
          const cleared = await refusal(
            api.post(
              `/vendor/products/${productId}`,
              { shipping_profile_id: empty },
              sellerHeaders
            )
          )
          expect(cleared.status).toEqual(400)
        }
        expect(await liveProfiles(productId)).toEqual([bulk.id])
      })

      it("lets the operator move a product from the admin drawer", async () => {
        const moved = await api.post(
          `/admin/products/${productId}`,
          { shipping_profile_id: fragile.id },
          adminHeaders
        )
        expect(moved.status).toEqual(200)
        expect(await liveProfiles(productId)).toEqual([fragile.id])

        // What the drawer reads to start its picker on the product's profile.
        const { data } = await api.get(
          `/admin/products/${productId}?fields=*shipping_profile`,
          adminHeaders
        )
        expect(data.product.shipping_profile.id).toEqual(fragile.id)
      })
    })
  },
})
