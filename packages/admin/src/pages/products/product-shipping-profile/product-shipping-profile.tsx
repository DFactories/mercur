import { Heading } from "@medusajs/ui";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";

import { RouteDrawer } from "../../../components/modals";
import { useProduct } from "../../../hooks/api/products";
import { ProductShippingProfileForm } from "./components/product-organization-form";

export const ProductShippingProfile = () => {
  const { id } = useParams();
  const { t } = useTranslation();

  // The picker starts on the product's profile; read without it, an untouched
  // save would send null and take the product off its profile.
  const { product, isLoading, isError, error } = useProduct(id!, {
    fields: "*shipping_profile",
  });

  if (isError) {
    throw error;
  }

  return (
    <RouteDrawer data-testid="product-shipping-profile-drawer">
      <RouteDrawer.Header data-testid="product-shipping-profile-drawer-header">
        <RouteDrawer.Title
          asChild
          data-testid="product-shipping-profile-drawer-title"
        >
          <Heading data-testid="product-shipping-profile-drawer-title-text">
            {t("products.shippingProfile.edit.header")}
          </Heading>
        </RouteDrawer.Title>
      </RouteDrawer.Header>
      {!isLoading && product && (
        <ProductShippingProfileForm product={product} />
      )}
    </RouteDrawer>
  );
};
