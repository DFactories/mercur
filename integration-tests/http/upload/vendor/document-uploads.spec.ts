import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"

import { createSellerUser } from "../../../helpers/create-seller-user"

jest.setTimeout(50000)

type UploadFile = { name: string; type: string; content: string }

const multipart = (files: UploadFile[]) => {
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

const PDF_CONTENT = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"

// Upstream 2.5.0 opens POST /vendor/uploads/documents for PDFs. Seller uploads
// stay images only here (no SVG, no PDF), so the route does not exist and the
// image route keeps refusing PDFs.
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - Document uploads stay closed", () => {
      let appContainer: MedusaContainer
      let headers: { headers: Record<string, string> }

      beforeAll(() => {
        appContainer = getContainer()
      })

      beforeEach(async () => {
        const result = await createSellerUser(appContainer, {
          email: "documents@test.com",
          name: "Documents",
        })
        headers = result.headers
      })

      const upload = (path: string, files: UploadFile[]) => {
        const { body, contentType } = multipart(files)
        return api
          .post(path, body, {
            headers: { ...headers.headers, "content-type": contentType },
          })
          .catch((e: { response: unknown }) => e.response)
      }

      it("has no document upload route", async () => {
        const pdf = await upload("/vendor/uploads/documents", [
          { name: "license.pdf", type: "application/pdf", content: PDF_CONTENT },
        ])
        expect(pdf.status).toEqual(404)

        const png = await upload("/vendor/uploads/documents", [
          { name: "logo.png", type: "image/png", content: "\x89PNG\r\n\x1a\n" },
        ])
        expect(png.status).toEqual(404)
      })

      it.each([
        { name: "license.pdf", type: "application/pdf", content: PDF_CONTENT },
        { name: "logo.svg", type: "image/svg+xml", content: "<svg/>" },
        { name: "page.html", type: "text/html", content: "<script>1</script>" },
      ])("refuses $name sent as $type on the image route", async (file) => {
        const response = await upload("/vendor/uploads", [file])

        expect(response.status).toEqual(400)
        expect(response.data.message).toContain(file.name)
      })
    })
  },
})
