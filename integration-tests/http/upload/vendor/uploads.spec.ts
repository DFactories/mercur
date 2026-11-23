import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { SellerRole } from "@mercurjs/types"

import { createSellerUser } from "../../../helpers/create-seller-user"

jest.setTimeout(50000)

const multipart = (
  files: { name: string; type: string; content: string }[]
) => {
  const boundary = `----mercur-${Date.now()}`
  const body = files
    .map(
      (file) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n${file.content}\r\n`
    )
    .join("")

  return {
    body: `${body}--${boundary}--\r\n`,
    contentType: `multipart/form-data; boundary=${boundary}`,
  }
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - Uploads", () => {
      let appContainer: MedusaContainer
      let headers: { headers: Record<string, string> }
      let seller: { id: string }
      let member: { id: string }

      beforeAll(() => {
        appContainer = getContainer()
      })

      beforeEach(async () => {
        const result = await createSellerUser(appContainer, {
          email: "uploader@test.com",
          name: "Uploader",
        })
        headers = result.headers
        seller = result.seller as { id: string }
        member = result.member
      })

      const upload = (files: { name: string; type: string; content: string }[]) => {
        const { body, contentType } = multipart(files)
        return api
          .post("/vendor/uploads", body, {
            headers: { ...headers.headers, "content-type": contentType },
          })
          .catch((e: { response: unknown }) => e.response)
      }

      it("rejects html uploads", async () => {
        const response = await upload([
          { name: "page.html", type: "text/html", content: "<script>1</script>" },
        ])

        expect(response.status).toEqual(400)
        expect(response.data.message).toContain("page.html")
      })

      it("rejects svg uploads", async () => {
        const response = await upload([
          { name: "logo.svg", type: "image/svg+xml", content: "<svg/>" },
        ])

        expect(response.status).toEqual(400)
      })

      it("rejects an allowed mime type with a mismatched extension", async () => {
        const response = await upload([
          { name: "logo.html", type: "image/png", content: "png" },
        ])

        expect(response.status).toEqual(400)
      })

      it("rejects the whole batch when one file is not allowed", async () => {
        const response = await upload([
          { name: "logo.png", type: "image/png", content: "png" },
          { name: "page.html", type: "text/html", content: "<html/>" },
        ])

        expect(response.status).toEqual(400)
      })

      it("accepts image uploads", async () => {
        const response = await upload([
          { name: "logo.png", type: "image/png", content: "png" },
          { name: "photo.JPG", type: "image/jpeg", content: "jpg" },
        ])

        expect(response.status).toEqual(200)
        expect(response.data.files).toHaveLength(2)
      })

      // The seats that hold neither `products:edit` nor `store:edit` still
      // change their own profile photo through this route.
      describe("for a seat that edits neither products nor the store", () => {
        const seat = async (roleId: string) => {
          const sellerModule: any = appContainer.resolve("seller")
          const [sellerMember] = await sellerModule.listSellerMembers({
            seller_id: seller.id,
            member_id: member.id,
          })
          await sellerModule.updateSellerMembers({
            id: sellerMember.id,
            role_id: roleId,
            is_owner: false,
          })
        }

        it.each([
          SellerRole.ORDER_MANAGEMENT,
          SellerRole.ACCOUNTING,
          SellerRole.SUPPORT,
        ])("accepts an image from %s", async (roleId) => {
          await seat(roleId)

          const response = await upload([
            { name: "me.png", type: "image/png", content: "png" },
          ])

          expect(response.status).toEqual(200)
          expect(response.data.files).toHaveLength(1)
        })

        it("still refuses an svg and a pdf", async () => {
          await seat(SellerRole.SUPPORT)

          const svg = await upload([
            { name: "me.svg", type: "image/svg+xml", content: "<svg/>" },
          ])
          const pdf = await upload([
            { name: "licence.pdf", type: "application/pdf", content: "%PDF-1.4" },
          ])

          expect(svg.status).toEqual(400)
          expect(pdf.status).toEqual(400)
        })
      })

      it("refuses an actor that is not a member of the store", async () => {
        const stranger = await createSellerUser(appContainer, {
          email: "stranger@test.com",
          name: "Another Store",
        })
        const { body, contentType } = multipart([
          { name: "logo.png", type: "image/png", content: "png" },
        ])

        const response = await api
          .post("/vendor/uploads", body, {
            headers: {
              ...stranger.headers.headers,
              "x-seller-id": seller.id,
              "content-type": contentType,
            },
          })
          .catch((e: { response: unknown }) => e.response)

        expect(response.status).toEqual(403)
      })
    })
  },
})
