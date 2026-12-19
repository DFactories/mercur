import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"
import { createSellerUser } from "../../helpers/create-seller-user"
import { createShippingProfile } from "../../helpers/create-shipping-profile"

jest.setTimeout(120000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Link tables of a database from the 2.3 line", () => {
      let container: MedusaContainer

      beforeAll(() => {
        container = getContainer()
      })

      // On a 2.3 database the shipping_profile <> seller link records which store
      // made each profile, the input of the profile mapping. If the link were no
      // longer defined, `db:migrate` would plan to drop its table and stop at a
      // prompt before the new link tables and the migration scripts.
      it("keeps the store-made shipping profile link readable and hides it from stores", async () => {
        const { seller, headers } = await createSellerUser(container, {
          email: "link-tables-seller@test.com",
          name: "Link Tables Seller",
        })
        const profile = await createShippingProfile(container, { name: "Made by a store on 2.3" })

        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.FULFILLMENT]: { shipping_profile_id: profile.id },
          [MercurModules.SELLER]: { seller_id: seller.id },
        })

        const {
          data: [linked],
        } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "seller",
          fields: ["id", "shipping_profiles.id"],
          filters: { id: seller.id },
        })
        expect(linked.shipping_profiles.map((row: { id: string }) => row.id)).toEqual([profile.id])

        const read = await api.get(
          `/vendor/shipping-profiles/${profile.id}?fields=*seller`,
          headers
        )
        expect(read.status).toEqual(200)
        expect(read.data.shipping_profile.seller).toBeUndefined()
      })
    })
  },
})
