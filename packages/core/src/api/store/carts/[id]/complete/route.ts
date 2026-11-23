import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

import { completeCartWithSplitOrdersWorkflow } from "../../../../../workflows/cart"
import {
    normalizeOrderPaymentCollections,
    withCartPaymentCollectionFields,
} from "../../../../utils/split-order-payment-status"
import { defaultStoreCartFields, refetchCart } from "../../helpers"
import { StoreCompleteCartParamsType } from "./validators"

export const POST = async (
    req: MedusaRequest<{}, StoreCompleteCartParamsType>,
    res: MedusaResponse<HttpTypes.StoreCompleteCartResponse>
) => {
    const cart_id = req.params.id

    const { errors, result } = await completeCartWithSplitOrdersWorkflow(req.scope).run({
        input: { cart_id },
        throwOnError: false,
    })

    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

    if (errors?.[0]) {
        const error = errors[0].error
        const statusOKErrors: string[] = [
            MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR,
            MedusaError.Types.PAYMENT_REQUIRES_MORE_ERROR,
        ]

        const cart = await refetchCart(
            cart_id,
            req.scope,
            defaultStoreCartFields
        )

        if (!statusOKErrors.includes(error?.type)) {
            throw error
        }

        res.status(200).json({
            type: "cart",
            cart,
            error: {
                message: error.message,
                name: error.name,
                type: error.type,
            },
        })
        return
    }

    const { data: orderGroups } = await query.graph({
        entity: "order_group",
        // Each order is paid through the cart's collection until a capture
        // splits it, so it is read the way /store/orders reads it.
        fields: [
            ...req.queryConfig.fields,
            ...withCartPaymentCollectionFields([]).map((field) => `orders.${field}`),
        ],
        filters: { id: result.order_group_id },
    })

    orderGroups[0]?.orders?.forEach((order) =>
        normalizeOrderPaymentCollections(order as never)
    )

    res.status(200).json({
        type: "order_group",
        order_group: orderGroups[0],
    })
}
