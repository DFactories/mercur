import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { CreateProductChangeActionDTO, MercurModules } from "@mercurjs/types"

import type ProductChangeModuleService from "../../../modules/product-edit/service"

export const createProductChangeActionsStepId =
  "pc-create-product-change-actions"

export const createProductChangeActionsStep = createStep(
  createProductChangeActionsStepId,
  async (data: CreateProductChangeActionDTO[], { container }) => {
    if (!data.length) {
      return new StepResponse([], [])
    }
    const service = container.resolve<ProductChangeModuleService>(
      MercurModules.PRODUCT_EDIT,
    )
    // collapseProductChangeActions tells saves apart by created_at, which the
    // ORM would otherwise stamp row by row as the clock moves.
    const created_at = new Date()
    const created = await service.createProductChangeActions(
      data.map((action) => ({ ...action, created_at })),
    )
    return new StepResponse(
      created,
      created.map((a) => a.id),
    )
  },
  async (ids: string[] | undefined, { container }) => {
    if (!ids?.length) {
      return
    }
    const service = container.resolve<ProductChangeModuleService>(
      MercurModules.PRODUCT_EDIT,
    )
    await service.deleteProductChangeActions(ids)
  },
)
