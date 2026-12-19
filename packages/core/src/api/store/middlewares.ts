import { MiddlewareRoute } from "@medusajs/medusa"

import { storeCartsMiddlewares } from "./carts/middlewares"
import { storeOffersMiddlewares } from "./offers/middlewares"
import { storeOrderGroupsMiddlewares } from "./order-groups/middlewares"
import { storeOrdersMiddlewares } from "./orders/middlewares"
import { storeProductAttributesMiddlewares } from "./product-attributes/middlewares"
import { storeProductCategoriesMiddlewares } from "./product-categories/middlewares"
import { storeProductsMiddlewares } from "./products/middlewares"
import { storePublishedProductsMiddlewares } from "./published-products"
import { storeSellersMiddlewares } from "./sellers/middlewares"
import { storeReviewsMiddlewares } from "./reviews/middlewares"

export const storeMiddlewares: MiddlewareRoute[] = [
  ...storeCartsMiddlewares,
  ...storeOffersMiddlewares,
  ...storeOrderGroupsMiddlewares,
  ...storeOrdersMiddlewares,
  ...storeProductAttributesMiddlewares,
  ...storeProductCategoriesMiddlewares,
  ...storeProductsMiddlewares,
  ...storeSellersMiddlewares,
  ...storeReviewsMiddlewares,
  // After every validator, so the query config it extends is already set.
  ...storePublishedProductsMiddlewares,
]
