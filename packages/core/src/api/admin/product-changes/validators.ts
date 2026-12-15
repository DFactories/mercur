import { z } from "zod"
import { WithAdditionalData } from "@medusajs/medusa/api/utils/validators"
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
