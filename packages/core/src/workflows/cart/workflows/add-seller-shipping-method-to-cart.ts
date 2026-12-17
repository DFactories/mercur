import { CartWorkflowEvents, MedusaError, PromotionActions, PromotionStatus } from "@medusajs/framework/utils"
import {
    createHook,
    createWorkflow,
    parallelize,
    transform,
    when,
    WorkflowData,
    WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
<<<<<<< HEAD
import { acquireLockStep, addShippingMethodToCartStep, AddShippingMethodToCartWorkflowInput, emitEventStep, listShippingOptionsForCartWithPricingWorkflow, refreshCartItemsWorkflow, releaseLockStep, removeShippingMethodFromCartStep, useQueryGraphStep, useRemoteQueryStep, validateAndReturnShippingMethodsDataStep, validateCartShippingOptionsPriceStep, validateCartShippingOptionsStep, validateCartStep } from "@medusajs/medusa/core-flows"
import { AdditionalData } from "@medusajs/types"
import { cartFieldsForRefreshSteps } from "../utils"
import { validateCartShippingProfileParityStep } from "../steps"
=======
import { acquireLockStep, addShippingMethodToCartStep, AddShippingMethodToCartWorkflowInput, emitEventStep, refreshPaymentCollectionForCartWorkflow, releaseLockStep, removeShippingMethodFromCartStep, updateCartPromotionsWorkflow, upsertTaxLinesWorkflow, useQueryGraphStep, useRemoteQueryStep, validateAndReturnShippingMethodsDataStep, validateCartShippingOptionsPriceStep, validateCartShippingOptionsStep, validateCartStep } from "@medusajs/medusa/core-flows"
import { AdditionalData, ShippingOptionDTO } from "@medusajs/types"
import { cartFieldsForRefreshAfterWrite, cartFieldsForRefreshSteps } from "../utils"
import { listSellerShippingOptionsForCartWorkflow } from "./list-seller-shipping-options-for-cart"

type PricedSellerShippingOption = ShippingOptionDTO & {
    calculated_price?: {
        calculated_amount: number
        is_calculated_price_tax_inclusive?: boolean
    } | null
    service_zone?: {
        fulfillment_set?: { location?: Record<string, unknown> | null } | null
    } | null
}
>>>>>>> origin/upstream/2.5.0-pin

export const addSellerShippingMethodToCartWorkflow = createWorkflow(
    {
        name: "add-seller-shipping-method-to-cart",
    },
    (
        input: WorkflowData<AddShippingMethodToCartWorkflowInput & AdditionalData>
    ) => {
        acquireLockStep({
            key: input.cart_id,
            timeout: 2,
            ttl: 10,
        })

        const cart = useRemoteQueryStep({
            entry_point: "cart",
            fields: cartFieldsForRefreshSteps,
            variables: { id: input.cart_id },
            list: false,
            throw_if_key_not_found: true,
        })

        // AN ARRAY, not a Set. `filters` is handed to the query graph, which
        // builds an `IN (…)` only for an array — a Set reaches it as an empty
        // object, so `allShippingOptions` came back with nothing and the
        // seller-scoped removal below silently had no sellers to scope by.
        const allShippingOptionsIds = transform({ input, cart }, (data) => {
            return Array.from(new Set([...data.input.options.map((option) => option.id), ...data.cart.shipping_methods.map((sm) => sm.shipping_option_id)]))
        })

        validateCartStep({ cart })

        const validate = createHook("validate", {
            input,
            cart,
        })

        const optionIds = transform({ input }, (data) => {
            return (data.input.options ?? []).map((i) => i.id)
        })

        // Medusa prices options from the cart's sales channel, which in a
        // marketplace spans every seller's warehouse. The seller-scoped listing
        // starts from the sellers in the cart instead.
        const [allShippingOptions, sellerShippingOptions] = parallelize(
            useQueryGraphStep({
                entity: "shipping_option",
                fields: ['id', 'name', 'shipping_profile_id', 'seller.id'],
                filters: { id: allShippingOptionsIds },
            }).config({
                name: "shipping-options-with-sellers-query",
            }),
            listSellerShippingOptionsForCartWorkflow.runAsStep({
                input: {
                    option_ids: optionIds,
                    cart_id: cart.id,
                    is_return: false,
                    additional_data: input.additional_data,
                },
            })
        )

        const shippingOptions = transform(
            { sellerShippingOptions },
            ({ sellerShippingOptions }) =>
                Object.values(sellerShippingOptions).flat() as PricedSellerShippingOption[]
        )

        validateCartShippingOptionsStep({
            option_ids: optionIds,
            prefetched_shipping_options: shippingOptions,
        })

        validateCartShippingOptionsPriceStep({ shippingOptions })

        const validateShippingMethodsDataInput = transform(
            { input, shippingOptions, cart },
            ({ input, shippingOptions, cart }) => {
                return input.options.map((inputOption) => {
                    const shippingOption = shippingOptions.find(
                        (so) => so.id === inputOption.id
                    )

                    return {
                        id: inputOption.id,
                        provider_id: shippingOption?.provider_id as string,
                        option_data: shippingOption?.data ?? {},
                        method_data: inputOption.data ?? {},
                        context: {
                            ...cart,
                            from_location: shippingOption?.service_zone?.fulfillment_set?.location ?? {},
                        },
                    }
                })
            }
        )

        const validatedMethodData = validateAndReturnShippingMethodsDataStep(
            validateShippingMethodsDataInput
        )

        const shippingMethodInput = transform(
            {
                input,
                shippingOptions,
                allShippingOptions,
                validatedMethodData,
            },
            (data) => {
                const sellerOfOption = new Map(
                    data.allShippingOptions.data.map((so) => [so.id, so.seller?.id])
                )
                const options = (data.input.options ?? []).map((option) => {
                    const shippingOption = data.shippingOptions.find(
                        (so) => so.id === option.id
                    )!

                    if (!shippingOption?.calculated_price) {
                        throw new MedusaError(
                            MedusaError.Types.INVALID_DATA,
                            `Shipping option with ID ${shippingOption.id} do not have a price`
                        )
                    }

                    const methodData = data.validatedMethodData?.find((methodData) => {
                        return methodData?.[option.id]
                    })

                    return {
                        shipping_option_id: shippingOption.id,
                        amount: shippingOption.calculated_price.calculated_amount,
                        is_tax_inclusive:
                            !!shippingOption.calculated_price
                                .is_calculated_price_tax_inclusive,
                        data: methodData?.[option.id] ?? {},
                        name: shippingOption.name,
                        cart_id: data.input.cart_id,
                        metadata: { seller_id: sellerOfOption.get(shippingOption.id) ?? null },
                    }
                })

                return options
            }
        )

        const shippingMethodIdsToRemove = transform({ cart, allShippingOptions, input }, ({ cart, allShippingOptions, input }) => {
            const shippingOptionIdsToAdd = input.options.map((option) => option.id)
            const shippingOptionsMap = new Map(allShippingOptions.data.map(so => [so.id, so]))

            const sellerIdsBeingAdded = new Set<string>(
                shippingOptionIdsToAdd
                    .map(id => shippingOptionsMap.get(id)?.seller?.id)
                    .filter(Boolean) as string[]
            )

            return cart.shipping_methods
                .filter(sm => {
                    const shippingOption = shippingOptionsMap.get(sm.shipping_option_id)
                    return shippingOption && sellerIdsBeingAdded.has(shippingOption.seller?.id)
                })
                .map(sm => sm.id)
        })

        // WOULD COMPLETION REFUSE WHAT WE ARE ABOUT TO WRITE? Asked before
        // anything is removed or created: completion needs every shipping
        // line's OFFER profile among the methods' profiles, and it runs in the
        // payment callback — after the buyer has paid. See
        // `../utils/shipping-profile-parity`.
        const optionsBeingAdded = transform(
            { allShippingOptions, input },
            ({ allShippingOptions, input }) => {
                const byId = new Map(
                    (allShippingOptions.data ?? []).map((so) => [so.id, so])
                )

                return (input.options ?? []).map((option) => ({
                    id: option.id,
                    name: byId.get(option.id)?.name ?? "",
                    shipping_profile_id:
                        byId.get(option.id)?.shipping_profile_id ?? null,
                }))
            }
        )

        // READ THE WAY COMPLETION READS IT: `useQueryGraphStep`, the same
        // line-item → offer link. Judging from a different reading of the same
        // data is how a guard refuses carts completion is perfectly happy with.
        const cartForParity = useQueryGraphStep({
            entity: "cart",
            fields: [
                "items.requires_shipping",
                "items.offer.shipping_profile_id",
            ],
            filters: { id: input.cart_id },
            options: { isList: false },
        }).config({ name: "cart-shipping-profile-parity-query" })

        const parityItems = transform({ cartForParity }, ({ cartForParity }) => {
            const data = cartForParity.data as
                | { items?: unknown[] }
                | { items?: unknown[] }[]
                | undefined
            const cart = Array.isArray(data) ? data[0] : data
            return (cart?.items ?? []) as {
                requires_shipping?: boolean | null
            }[]
        })

        validateCartShippingProfileParityStep({
            items: parityItems,
            options: optionsBeingAdded,
        })

        const [, createdShippingMethods] = parallelize(
            removeShippingMethodFromCartStep({
                shipping_method_ids: shippingMethodIdsToRemove,
            }),
            addShippingMethodToCartStep({
                shipping_methods: shippingMethodInput,
            })
        )

        // The methods were priced a moment ago, so this skips Medusa's
        // refreshCartItemsWorkflow, which would price every method on the cart
        // a second time, and runs only the refresh steps the new methods need.
        const [{ data: refetchedCart }, { data: automaticPromotions }] = parallelize(
            useQueryGraphStep({
                entity: "cart",
                fields: cartFieldsForRefreshAfterWrite,
                filters: { id: cart.id },
                options: { isList: false },
            }).config({ name: "refetch-cart" }),
            useQueryGraphStep({
                entity: "promotion",
                fields: ["id"],
                filters: { is_automatic: true, status: PromotionStatus.ACTIVE },
                pagination: { take: 1 },
            }).config({ name: "get-automatic-promotions" })
        )

        upsertTaxLinesWorkflow.runAsStep({
            input: transform(
                { refetchedCart, createdShippingMethods },
                ({ refetchedCart, createdShippingMethods }) => ({
                    cart: refetchedCart,
                    items: [],
                    shipping_methods: createdShippingMethods,
                })
            ),
        })

        const cartPromoCodes = transform({ refetchedCart }, ({ refetchedCart }) =>
            (refetchedCart.promotions ?? [])
                .map((promotion) => promotion?.code)
                .filter((code): code is string => Boolean(code))
        )

        // Medusa re-applies promotions on every refresh; a cart without codes
        // has nothing to re-apply unless an automatic promotion is active.
        when(
            "refresh-cart-promotions",
            { cartPromoCodes, automaticPromotions },
            ({ cartPromoCodes, automaticPromotions }) => {
                return cartPromoCodes.length > 0 || automaticPromotions.length > 0
            }
        ).then(() => {
            updateCartPromotionsWorkflow.runAsStep({
                input: {
                    cart_id: cart.id,
                    promo_codes: cartPromoCodes,
                    action: PromotionActions.REPLACE,
                    force_refresh_payment_collection: false,
                },
            })
        })

        refreshPaymentCollectionForCartWorkflow.runAsStep({
            input: { cart: refetchedCart },
        })

        parallelize(
            emitEventStep({
                eventName: CartWorkflowEvents.UPDATED,
                data: { id: input.cart_id },
            }),
            releaseLockStep({
                key: cart.id,
            })
        )

        return new WorkflowResponse(void 0, {
            hooks: [validate],
        })
    }
)
