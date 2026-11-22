import {
  ClientError,
  InferClientInput,
  InferClientOutput,
} from "@mercurjs/client";
import {
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { sdk } from "../../lib/client";
import { queryClient } from "../../lib/query-client";
import { queryKeysFactory } from "../../lib/query-key-factory";
import { membersQueryKeys, useMe } from "./members";

const SELLERS_QUERY_KEY = "sellers" as const;
export const sellersQueryKeys = queryKeysFactory(SELLERS_QUERY_KEY);

export const useCurrentSeller = () => {
  const { seller_member, isPending, isError, error, isFetching } = useMe();
  const seller = seller_member?.seller;

  return {
    seller,
    currency_code: seller?.currency_code,
    isPending,
    isFetching,
    isError,
    error,
  };
};

export const useSeller = (
  id: string,
  query?: Omit<InferClientInput<typeof sdk.vendor.sellers.$id.query>, "$id">,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.vendor.sellers.$id.query>,
      ClientError
    >,
    "queryFn" | "queryKey"
  >,
) => {
  const { data, ...rest } = useQuery({
    queryKey: sellersQueryKeys.detail(id, query),
    queryFn: () => sdk.vendor.sellers.$id.query({ $id: id, ...query }),
    ...options,
  });

  return { ...data, ...rest };
};

export const useSellerHandleAvailability = (
  handle: string,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.vendor.sellers.handleAvailability.query>,
      ClientError
    >,
    "queryFn" | "queryKey"
  >,
) => {
  const { data, ...rest } = useQuery({
    queryKey: [...sellersQueryKeys.all, "handle-availability", handle],
    queryFn: () => sdk.vendor.sellers.handleAvailability.query({ handle }),
    staleTime: 30_000,
    ...options,
  });

  return { ...data, ...rest };
};

export const useSellers = (
  query?: InferClientInput<typeof sdk.vendor.sellers.query>,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.vendor.sellers.query>,
      ClientError
    >,
    "queryFn" | "queryKey"
  >,
) => {
  const { data, ...rest } = useQuery({
    queryKey: sellersQueryKeys.list(query),
    queryFn: () => sdk.vendor.sellers.query({ ...query }),
    ...options,
  });

  return { ...data, ...rest };
};

export const useSelectSeller = (
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.vendor.sellers.select.mutate>,
    ClientError,
    InferClientInput<typeof sdk.vendor.sellers.select.mutate>
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) => sdk.vendor.sellers.select.mutate(payload),
    onSuccess: (data, variables, context) => {
      // Everything cached so far belongs to the previous store, and query keys
      // carry no store id: without a reset its orders, products and customers
      // stay on screen under the new store for the 90 s staleTime.
      void queryClient.resetQueries();
      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useUpdateSeller = (
  id: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.vendor.sellers.$id.mutate>,
    ClientError,
    Omit<InferClientInput<typeof sdk.vendor.sellers.$id.mutate>, "$id">
  >,
) => {
  return useMutation({
    mutationFn: (payload) =>
      sdk.vendor.sellers.$id.mutate({ $id: id, ...payload }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: sellersQueryKeys.all,
      });
      queryClient.invalidateQueries({
        queryKey: membersQueryKeys.me(),
      });
      options?.onSuccess?.(data, variables, context);
    },
    ...options,
  });
};

export const useUpdateSellerAddress = (
  id: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.vendor.sellers.$id.address.mutate>,
    ClientError,
    Omit<InferClientInput<typeof sdk.vendor.sellers.$id.address.mutate>, "$id">
  >,
) => {
  return useMutation({
    mutationFn: (payload) =>
      sdk.vendor.sellers.$id.address.mutate({ $id: id, ...payload }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: sellersQueryKeys.all,
      });
      queryClient.invalidateQueries({
        queryKey: membersQueryKeys.me(),
      });
      options?.onSuccess?.(data, variables, context);
    },
    ...options,
  });
};

export const useUpdateSellerPaymentDetails = (
  id: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.vendor.sellers.$id.paymentDetails.mutate>,
    ClientError,
    Omit<
      InferClientInput<typeof sdk.vendor.sellers.$id.paymentDetails.mutate>,
      "$id"
    >
  >,
) => {
  return useMutation({
    mutationFn: (payload) =>
      sdk.vendor.sellers.$id.paymentDetails.mutate({ $id: id, ...payload }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: sellersQueryKeys.all,
      });
      queryClient.invalidateQueries({
        queryKey: membersQueryKeys.me(),
      });
      options?.onSuccess?.(data, variables, context);
    },
    ...options,
  });
};

export const useUpdateSellerProfessionalDetails = (
  id: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.vendor.sellers.$id.professionalDetails.mutate>,
    ClientError,
    Omit<
      InferClientInput<
        typeof sdk.vendor.sellers.$id.professionalDetails.mutate
      >,
      "$id"
    >
  >,
) => {
  return useMutation({
    mutationFn: (payload) =>
      sdk.vendor.sellers.$id.professionalDetails.mutate({
        $id: id,
        ...payload,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: sellersQueryKeys.all,
      });
      queryClient.invalidateQueries({
        queryKey: membersQueryKeys.me(),
      });
      options?.onSuccess?.(data, variables, context);
    },
    ...options,
  });
};

export const useDeleteSellerProfessionalDetails = (
  id: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.vendor.sellers.$id.professionalDetails.delete>,
    ClientError
  >,
) => {
  return useMutation({
    mutationFn: () =>
      sdk.vendor.sellers.$id.professionalDetails.delete({ $id: id }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: sellersQueryKeys.all,
      });
      queryClient.invalidateQueries({
        queryKey: membersQueryKeys.me(),
      });
      options?.onSuccess?.(data, variables, context);
    },
    ...options,
  });
};

export const useCreateSellerAccount = (
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.vendor.sellers.mutate>,
    ClientError,
    InferClientInput<typeof sdk.vendor.sellers.mutate>
  >,
) => {
  return useMutation({
    mutationFn: (payload) => sdk.vendor.sellers.mutate(payload),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: sellersQueryKeys.all,
      });
      options?.onSuccess?.(data, variables, context);
    },
    ...options,
  });
};

// --- Store phone (OTP) verification ----------------------------------------

type SellerPhoneOtpResult = { success?: boolean; verified?: boolean };

/**
 * Start verification of the selected store's phone. The backend auto-verifies
 * (returns `{ verified: true }`, no SMS) when the store phone is the owner's own
 * login phone; otherwise it sends a code (`{ success: true }`).
 */
export const useRequestSellerPhoneOtp = (
  options?: UseMutationOptions<SellerPhoneOtpResult, ClientError, void>,
) => {
  return useMutation({
    mutationFn: async () =>
      (await sdk.vendor.sellers.me.phone.requestOtp.mutate(
        {},
      )) as SellerPhoneOtpResult,
    onSuccess: (data, variables, context) => {
      // Auto-verify path updates the seller — refresh so the badge flips.
      if (data?.verified) {
        queryClient.invalidateQueries({ queryKey: membersQueryKeys.me() });
        queryClient.invalidateQueries({ queryKey: sellersQueryKeys.all });
      }
      options?.onSuccess?.(data, variables, context);
    },
    ...options,
  });
};

/** Confirm the store phone with the OTP code. */
export const useVerifySellerPhoneOtp = (
  options?: UseMutationOptions<
    { verified: boolean },
    ClientError,
    { code: string }
  >,
) => {
  return useMutation({
    mutationFn: async (payload: { code: string }) =>
      (await sdk.vendor.sellers.me.phone.verifyOtp.mutate(payload)) as {
        verified: boolean;
      },
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: membersQueryKeys.me() });
      queryClient.invalidateQueries({ queryKey: sellersQueryKeys.all });
      options?.onSuccess?.(data, variables, context);
    },
    ...options,
  });
};
