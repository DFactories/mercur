import { requireAnyPermission } from "../../utils"
import multer from "multer"
import { extname } from "path"

import { MiddlewareRoute } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

const ALLOWED_UPLOADS: Record<string, readonly string[]> = {
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/gif": [".gif"],
  "image/webp": [".webp"],
  "image/avif": [".avif"],
  "image/heic": [".heic"],
}

// A browser on a machine without the HEIF codec (Windows, mostly) sends a HEIC
// photo as `application/octet-stream`, or with no type at all. Both panels
// offer HEIC, so the extension decides for exactly those two cases.
const UNTYPED_UPLOADS: readonly string[] = [".heic"]

// multer tells busboy to read multipart filenames as latin1 unless asked
// otherwise, but browsers send them as UTF-8 bytes. Every non-ASCII name came
// out mangled — a Persian photo name `۲۰۲۶۰۷۰۶_۱۹۳۴۵۲` was stored in the bucket
// as `Û²Û°Û²Û¶…` — and that string becomes part of the file's public URL.
const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  fileFilter: (_req, file, callback) => {
    const mimeType = file.mimetype?.split(";")[0].trim().toLowerCase() ?? ""
    const extension = extname(file.originalname ?? "").toLowerCase()
    const extensions =
      ALLOWED_UPLOADS[mimeType] ??
      (mimeType === "" || mimeType === "application/octet-stream"
        ? UNTYPED_UPLOADS
        : undefined)

    if (!extensions || !extensions.includes(extension)) {
      return callback(
        new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `File "${file.originalname}" is not an allowed upload type`
        )
      )
    }

    callback(null, true)
  },
})

export const vendorUploadsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["POST"],
    matcher: "/vendor/uploads",
    middlewares: [
      // Product media and the store logo/banner both upload through here.
      requireAnyPermission([
        { key: "products", right: "edit" },
        { key: "store", right: "edit" },
      ]),
      upload.array("files"),
    ],
  },
]
