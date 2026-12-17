import { Modules } from "@medusajs/framework/utils"
import type { IProductModuleService } from "@medusajs/framework/types"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export const deleteProductOptionsOnCreateRollbackStepId =
  "mercur-delete-product-options-on-create-rollback"

/**
 * Does nothing unless the create rolls back. Medusa undoes a create by
 * hard-deleting the product, which detaches its options without deleting them,
 * so the exclusive `__default__` placeholder of every failed create stayed live
 * and linked to nothing. Its compensation runs just before that delete.
 */
export const deleteProductOptionsOnCreateRollbackStep = createStep(
  deleteProductOptionsOnCreateRollbackStepId,
  async (productIds: string[]) => new StepResponse(void 0, productIds),
  async (productIds, { container }) => {
    if (!productIds?.length) {
      return
    }
    const productModule = container.resolve<IProductModuleService>(
      Modules.PRODUCT
    )
    const products = await productModule.listProducts(
      { id: productIds },
      { relations: ["options"] }
    )
    const pairs = products.flatMap((p) =>
      (p.options ?? [])
        .filter((o) => o.is_exclusive)
        .map((o) => ({ product_id: p.id, product_option_id: o.id }))
    )

    // Detaching is what soft-deletes an exclusive option left with no product.
    if (pairs.length) {
      await productModule.removeProductOptionFromProduct(pairs)
    }
  }
)
