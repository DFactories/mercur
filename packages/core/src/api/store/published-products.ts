import {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { ProductStatus } from "@medusajs/framework/utils"

const PRODUCTS = "products"

// Each `products` relation a field reaches also selects its status, which the
// response filter below needs.
const withProductStatus = (fields: string[]): string[] => {
  const extra = new Set<string>()
  for (const field of fields) {
    const segments = field.replace(/^[*+-]/, "").split(".")
    segments.forEach((segment, i) => {
      if (segment === PRODUCTS) {
        extra.add([...segments.slice(0, i + 1), "status"].join("."))
      }
    })
  }
  return [...fields, ...Array.from(extra).filter((f) => !fields.includes(f))]
}

const keepPublishedProducts = (node: unknown): void => {
  if (Array.isArray(node)) {
    node.forEach(keepPublishedProducts)
    return
  }
  if (!node || typeof node !== "object") {
    return
  }
  const record = node as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (key === PRODUCTS && Array.isArray(record[key])) {
      record[key] = (record[key] as { status?: unknown }[]).filter(
        (product) => product?.status === ProductStatus.PUBLISHED
      )
    }
    keepPublishedProducts(record[key])
  }
}

/**
 * Tags, types, collections and categories reach their products through the
 * product module, which knows nothing of publication: a draft linked to a
 * public tag was listed under it. Only published products leave these routes.
 */
const onlyPublishedProducts = (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  if (req.queryConfig?.fields) {
    req.queryConfig.fields = withProductStatus(req.queryConfig.fields)
  }

  const json = res.json.bind(res)
  res.json = ((body: unknown) => {
    keepPublishedProducts(body)
    return json(body)
  }) as typeof res.json

  return next()
}

export const storePublishedProductsMiddlewares: MiddlewareRoute[] = [
  "/store/product-tags",
  "/store/product-tags/:id",
  "/store/product-types",
  "/store/product-types/:id",
  "/store/collections",
  "/store/collections/:id",
  "/store/product-categories",
  "/store/product-categories/:id",
].map((matcher) => ({
  method: ["GET"],
  matcher,
  middlewares: [onlyPublishedProducts],
}))
