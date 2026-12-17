import { AdditionalData } from "@medusajs/framework/types"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import {
  createHook,
  createWorkflow,
  type Hook,
  type ReturnWorkflow,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  ProductChangeActionType,
  ProductChangeDTO,
} from "@mercurjs/types"

import { checkOfferedRemovalsStep } from "../steps"
import { productEditLockKey } from "../utils/product-change-lock"
import { prepareProductEditWorkflow } from "./prepare-product-edit"
import { stageProductChangeWorkflow } from "./stage-product-change"

export type ProductEditDeleteProductWorkflowInput = {
  product_id: string
  created_by?: string
  auto_confirm?: boolean
} & AdditionalData

export type ProductEditDeleteProductWorkflowHooks = [
  Hook<"validate", { input: ProductEditDeleteProductWorkflowInput }, unknown>,
]

export const productEditDeleteProductWorkflowId =
  "product-edit-delete-product"

export const productEditDeleteProductWorkflow: ReturnWorkflow<
  ProductEditDeleteProductWorkflowInput,
  ProductChangeDTO,
  ProductEditDeleteProductWorkflowHooks
> = createWorkflow(
  productEditDeleteProductWorkflowId,
  function (input: ProductEditDeleteProductWorkflowInput) {
<<<<<<< HEAD
    const productLockKey = transform({ input }, ({ input }) =>
      productEditLockKey(input.product_id),
=======
    const validate = createHook("validate", { input })

    validateNoPendingProductChangeStep(
      transform({ input }, ({ input }) => ({
        product_ids: [input.product_id],
        created_by: input.created_by,
      })),
>>>>>>> origin/upstream/2.5.0-pin
    )

    acquireLockStep({ key: productLockKey, timeout: 10, ttl: 60 }).config({
      name: "product-edit-acquire-lock",
    })

    // An unpublished product is deleted on the spot, whatever request is
    // still open on it: that request is canceled with it. Only a published
    // product's delete waits for an operator.
    checkOfferedRemovalsStep(
      transform({ input }, ({ input }) => ({
        variants: [],
        products: [
          { product_id: input.product_id, requested_by: input.created_by },
        ],
      })),
    ).config({ name: "pc-check-offered-product-removal" })

    const editMode = prepareProductEditWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        product_id: input.product_id,
        canceled_by: input.created_by,
        created_by: input.created_by,
      })),
    })

    const change = stageProductChangeWorkflow.runAsStep({
      input: transform({ input, editMode }, ({ input, editMode }) => ({
        product_id: input.product_id,
        created_by: input.created_by,
        auto_confirm: input.auto_confirm ?? editMode.direct,
        existing_change_id: input.auto_confirm
          ? null
          : editMode.existing_change_id,
        actions: [
          {
            product_id: input.product_id,
            action: ProductChangeActionType.PRODUCT_DELETE,
            details: {},
          },
        ],
      })),
    })

<<<<<<< HEAD
    releaseLockStep({ key: productLockKey }).config({
      name: "product-edit-release-lock",
    })

    return new WorkflowResponse(change)
=======
    return new WorkflowResponse(change, {
      hooks: [validate],
    })
>>>>>>> origin/upstream/2.5.0-pin
  },
)
