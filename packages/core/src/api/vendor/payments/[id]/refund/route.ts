import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

// Refunds are the operator's (owner's decision, 2026-11-23): a cancel or a
// dispute decision corrects the store's settlement and the partner's
// commission, and the operator refunds after it from the admin. A store's own
// refund paid the buyer back and left both whole. Every seat is refused, the
// owner's too, before anything is read.
export const POST = async (
  _req: AuthenticatedMedusaRequest,
  _res: MedusaResponse
) => {
  throw new MedusaError(
    MedusaError.Types.FORBIDDEN,
    "Only the marketplace operator can refund a payment"
  )
}
