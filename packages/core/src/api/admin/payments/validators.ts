import { z } from "zod"
import { AdminCreatePaymentRefund as MedusaAdminCreatePaymentRefund } from "@medusajs/medusa/api/admin/payments/validators"

export type AdminCreatePaymentRefundType = z.infer<
  typeof AdminCreatePaymentRefund
>
// A cart's payment pays every order of the cart and is linked to none of them,
// so a refund of it names the order it is for.
export const AdminCreatePaymentRefund = MedusaAdminCreatePaymentRefund.extend({
  order_id: z.string().optional(),
})
