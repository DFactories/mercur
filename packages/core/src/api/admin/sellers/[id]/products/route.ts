import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { HttpTypes } from "@mercurjs/types";

import { getSellerProductIds } from "../../../../vendor/products/helpers";
import { AdminGetSellerProductsParamsType } from "../../validators";

export const GET = async (
  req: AuthenticatedMedusaRequest<AdminGetSellerProductsParamsType>,
  res: MedusaResponse<HttpTypes.AdminProductListResponse>,
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);

  const productIds = await getSellerProductIds(req.scope, req.params.id);

  const { data: products, metadata } = await query.graph({
    entity: "product",
    fields: req.queryConfig.fields,
    filters: {
      ...req.filterableFields,
      $and: [{ id: productIds.length ? productIds : ["__none__"] }],
    },
    pagination: req.queryConfig.pagination,
  });

  res.json({
    products,
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  });
};
