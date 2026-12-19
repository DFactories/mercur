import { toast } from "@medusajs/ui";
import {
  ProductAttributeSection as SharedProductAttributeSection,
  useCan,
} from "@mercurjs/dashboard-shared";
import { ProductAttributeDTO } from "@mercurjs/types";
import { useTranslation } from "react-i18next";

import { useProductAttributes } from "@hooks/api";
import { canChangeProduct, isQueuedForReview } from "@lib/product-change";
import { useBatchProductAttributes } from "@hooks/api/products";

type ProductWithAttributes = {
  id: string;
  attributes?: ProductAttributeDTO[] | null;
  categories?: { id?: string | null }[] | null;
};

export const ProductAttributeSection = ({
  product,
}: {
  product: ProductWithAttributes;
}) => {
  const { t } = useTranslation();

  const canViewAttributes = useCan("product_attributes");

  const categoryId = product.categories?.[0]?.id;
  const { product_attributes } = useProductAttributes(
    { category_id: categoryId, is_required: true, scope: "product" },
    { enabled: !!categoryId && canViewAttributes },
  );

  const { mutateAsync } = useBatchProductAttributes(product.id);

  const onDeleteAttribute = async (attribute: ProductAttributeDTO) => {
    try {
      await mutateAsync(
        { remove: [attribute.id] },
        {
          onSuccess: (response) => {
            toast.success(
              isQueuedForReview(response)
                ? t("products.edit.requestSuccessToast")
                : t("products.edit.attributes.deleteSuccessToast"),
            );
          },
          onError: (error) => {
            toast.error(error.message);
          },
        },
      );
    } catch {
      // Error surfaced via the mutation's onError toast.
    }
  };

  return (
    <SharedProductAttributeSection
      product={product}
      requiredAttributes={product_attributes}
      onDeleteAttribute={onDeleteAttribute}
      readOnly={!canChangeProduct(product)}
    />
  );
};
