import { z } from "zod"
import {
  createFindParams,
  createOperatorMap,
  WithAdditionalData,
} from "@medusajs/medusa/api/utils/validators"
import { AdditionalData } from "@medusajs/framework/types"

const ConfirmProductChange = z
  .object({
    internal_note: z.string().optional(),
    revision: z.number().int().min(0).optional(),
  })
  .strict()
export type AdminConfirmProductChangeType = z.infer<
  typeof ConfirmProductChange
> &
  AdditionalData
export const AdminConfirmProductChange = WithAdditionalData(ConfirmProductChange)

const CancelProductChange = z
  .object({
    internal_note: z.string().optional(),
  })
  .strict()
export type AdminCancelProductChangeType = z.infer<
  typeof CancelProductChange
> &
  AdditionalData
export const AdminCancelProductChange = WithAdditionalData(CancelProductChange)

<<<<<<< HEAD
const RejectProductChange = z
  .object({
    reason: z.string().optional(),
    revision: z.number().int().min(0).optional(),
  })
  .strict()
export type AdminRejectProductChangeType = z.infer<
  typeof RejectProductChange
> &
  AdditionalData
export const AdminRejectProductChange = WithAdditionalData(RejectProductChange)
const InboxType = z.enum(["new_product", "update", "delete"])
=======
const RequestType = z.enum(["new_product", "update", "delete"])
>>>>>>> origin/upstream/2.5.0-pin

export type AdminGetProductChangesParamsType = z.infer<
  typeof AdminGetProductChangesParams
>
export const AdminGetProductChangesParams = createFindParams({
  offset: 0,
  limit: 20,
}).merge(
  z.object({
    q: z.string().optional(),
    id: z.union([z.string(), z.array(z.string())]).optional(),
    product_id: z.union([z.string(), z.array(z.string())]).optional(),
    seller_id: z.union([z.string(), z.array(z.string())]).optional(),
    type: z.union([RequestType, z.array(RequestType)]).optional(),
    created_at: createOperatorMap().optional(),
    updated_at: createOperatorMap().optional(),
  })
)
