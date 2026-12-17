import { asValue } from "@medusajs/framework/awilix"
import { ConfigModule, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IPermissionResolver,
  PERMISSIONS_MODULE,
  PermissionMap,
} from "@mercurjs/types"

import { createSellerUser } from "../../../helpers/create-seller-user"

jest.setTimeout(90000)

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
    body: Buffer.from(`${body}--${boundary}--\r\n`, "latin1"),
    contentType: `multipart/form-data; boundary=${boundary}`,
  }
}

const pdf = (name: string): UploadFile => ({
  name,
  type: "application/pdf",
  content: "%PDF-1.4",
})

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - Document upload guards", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      let granted: PermissionMap = {}

      const resolver: IPermissionResolver = {
        resolvePermissions: async () => granted,
      }

      const modulesConfig = () => {
        const config = container.resolve<ConfigModule>(
          ContainerRegistrationKeys.CONFIG_MODULE
        )
        config.modules ??= {}
        return config.modules as Record<string, unknown>
      }

      const useResolver = (permissions: PermissionMap) => {
        granted = permissions
        modulesConfig()[PERMISSIONS_MODULE] = { resolve: "test-permissions" }
        container.register(PERMISSIONS_MODULE, asValue(resolver))
      }

      const upload = (...files: UploadFile[]) => {
        const { body, contentType } = multipart(files)
        return api
          .post("/vendor/uploads/documents", body, {
            headers: { ...headers, "content-type": contentType },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
          })
          .catch((e: { response: unknown }) => e.response)
      }

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        const result = await createSellerUser(container, {
          email: "document-guards@test.com",
          name: "Document Guards",
        })
        headers = result.headers.headers
      })

      afterEach(() => {
        delete modulesConfig()[PERMISSIONS_MODULE]
      })

      // The route is closed in this fork (document-uploads.spec.ts): every
      // request upstream guards against is refused before anything is stored.
      it("refuses a file over the size limit", async () => {
        const response = await upload({
          name: "large.pdf",
          type: "application/pdf",
          content: `%PDF-1.4\n${"a".repeat(10 * 1024 * 1024)}`,
        })

        expect(response.status).toEqual(404)
      })

      it("refuses more than ten files in one request", async () => {
        const files = Array.from({ length: 11 }, (_, i) => pdf(`doc-${i}.pdf`))

        const response = await upload(...files)

        expect(response.status).toEqual(404)
      })

      it("refuses forged image contents", async () => {
        const forgedBoxSize = await upload({
          name: "photo.avif",
          type: "image/avif",
          content: `\xff\xff\xff\xffftypmif1\x00\x00\x00\x00${"x".repeat(300)}avif`,
        })
        expect(forgedBoxSize.status).toEqual(404)

        const refused = await upload({
          name: "logo.png",
          type: "image/png",
          content: "%PDF-1.4",
        })
        expect(refused.status).toEqual(404)
      })

      it("refuses every member, with or without edit rights", async () => {
        useResolver({ orders: "view" })
        expect((await upload(pdf("license.pdf"))).status).toEqual(404)

        useResolver({ store: "edit" })
        expect((await upload(pdf("license.pdf"))).status).toEqual(404)
      })
    })
  },
})
