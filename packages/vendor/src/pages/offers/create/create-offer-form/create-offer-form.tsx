import { zodResolver } from "@hookform/resolvers/zod";
import {
  buildScopedAdditionalData,
  useBuiltInFieldDefaults,
  useCan,
  useExtension,
} from "@mercurjs/dashboard-shared";
import { Button, toast } from "@medusajs/ui";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import { RouteFocusModal, useRouteModal } from "../../../../components/modals";
import { TabbedForm } from "../../../../components/tabbed-form/tabbed-form";
import { useOfferConditions } from "../../../../hooks/api/offer-conditions";
import { useBulkCreateOffers } from "../../../../hooks/api/offers";
import { castNumber } from "../../../../lib/cast-number";
import { useProducts } from "../../../../hooks/api/products";
import { useStockLocations } from "../../../../hooks/api/stock-locations";
import { useSellerCurrencies } from "../../common/use-seller-currencies";
import { CreateOfferCatalogueTab } from "./create-offer-catalogue";
import { CreateOfferStockLevelsAndPricesTab } from "./create-offer-stock-levels-and-prices";
import {
  buildCreateOfferSchema,
  CreateOfferFormValues,
  GRID_COLUMN_IDS,
  isRowOffered,
  OfferVariantRow,
  variantRowHasPrice,
} from "./schema";
import { includesVariant, readOfferCreatePrefill } from "./prefill";
import { submitInChunks } from "./submit-in-chunks";

const GRID_ZONE = "create";
const GRID_TAB = "stockLevelsAndPrices";
const GRID_SCOPE = {
  model: "offer",
  zone: GRID_ZONE,
  tab: GRID_TAB,
  exactTab: true,
};
const SEEDED_COLUMN_IDS = ["shipping_profile", "condition", "leadtime_to_ship"];

const asString = (value: unknown) =>
  typeof value === "string" ? value : undefined;

const asLeadtime = (value: unknown): number | "" =>
  typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : "";

const DEFAULTS: CreateOfferFormValues = {
  selected_product_ids: [],
  variants: [],
};

const numericOrZero = (v: number | string | undefined | null): number => {
  if (v === "" || v === null || v === undefined) return 0;
  return castNumber(v) || 0;
};

const attachErrorToRow = (
  message: string,
  rows: { row: OfferVariantRow; index: number; sku: string }[],
  form: { setError: (path: `variants.${number}.sku`, error: { type: string; message: string }) => void },
): boolean => {
  const variantMatch = message.match(/variant[^a-z0-9]*(?:with id[^a-z0-9]*)?['"`]?(var(?:iant)?_[A-Za-z0-9]+)/i);
  if (variantMatch) {
    const target = rows.find((r) => r.row.variant_id === variantMatch[1]);
    if (target) {
      form.setError(`variants.${target.index}.sku`, { type: "manual", message });
      return true;
    }
  }

  const skuMatch =
    message.match(/sku\s+['"`]([^'"`]+)['"`]/i) ||
    message.match(/duplicate[^']*['"`]([^'"`]+)['"`]/i);
  if (skuMatch) {
    const target = rows.find((r) => r.sku === skuMatch[1]);
    if (target) {
      form.setError(`variants.${target.index}.sku`, { type: "manual", message });
      return true;
    }
  }

  return false;
};

export const CreateOfferForm = () => {
  const { t } = useTranslation();
  const { handleSuccess } = useRouteModal();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // `?product_id=…&variant_id=…` opens the form on a known product (see
  // ./prefill). Read once: the selection is the producer's from then on.
  const [searchParams] = useSearchParams();
  const [prefill] = useState(() => readOfferCreatePrefill(searchParams));
  const extension = useExtension();
  const rowAdditionalData = useMemo(
    () =>
      buildScopedAdditionalData(extension, {
        model: "offer",
        zone: GRID_ZONE,
        tabs: [GRID_TAB],
        exactTab: true,
        builtInFieldIds: GRID_COLUMN_IDS,
      }),
    [extension],
  );
  const schema = useMemo(
    () => buildCreateOfferSchema(rowAdditionalData.schema),
    [rowAdditionalData],
  );
  const rowAdditionalDataDefaults = rowAdditionalData.defaults;
  const columnDefaults = useBuiltInFieldDefaults(GRID_SCOPE, SEEDED_COLUMN_IDS);
  const defaultShippingProfileId = asString(
    columnDefaults.values.shipping_profile,
  );
  const defaultLeadtime = asLeadtime(columnDefaults.values.leadtime_to_ship);
  const shippingProfileHidden = !!columnDefaults.hidden.shipping_profile;
  const stockOverride = extension.getFormFieldOverride(
    GRID_SCOPE.model,
    GRID_ZONE,
    "stock_locations",
    GRID_TAB,
    true,
  );
  const stockHidden =
    stockOverride.overridden &&
    (!stockOverride.field || !!stockOverride.field.hidden);
  const form = useForm<CreateOfferFormValues>({
    defaultValues: {
      ...DEFAULTS,
      selected_product_ids: prefill.productId ? [prefill.productId] : [],
    },
    resolver: zodResolver(schema),
  });

  const { mutateAsync: bulkCreateOffers } = useBulkCreateOffers();
  const { currencies, regions } = useSellerCurrencies();
  const canViewLocations = useCan("stock_locations");
  const { stock_locations } = useStockLocations(
    { limit: 100 },
    { enabled: canViewLocations }
  );

  const { offer_conditions } = useOfferConditions();
  const defaultConditionId =
    asString(columnDefaults.values.condition) ??
    offer_conditions?.[0]?.id ??
    "";

  const locationIds = (stock_locations ?? []).map((l) => l.id);

  const selectedProductIds = form.watch("selected_product_ids") ?? [];
  const selectedProductIdsKey = selectedProductIds.join(",");
  const locationsKey = locationIds.join(",");
  const currenciesKey = currencies.join(",");

  // Fetch the selected products with their variants — the stock & prices
  // tab fans each product out to one row per variant (SPEC-009).
  const { products: fetchedProducts } = useProducts(
    {
      id: selectedProductIds,
      limit: selectedProductIds.length || 1,
      fields:
        "id,title,thumbnail,variants.id,variants.title,variants.sku,variants.offers.id",
    },
    { enabled: selectedProductIds.length > 0 },
  );

  // Hydrate `variants` from the selected products' variants. Keep
  // already-edited rows by indexing the prior array by variant_id.
  useEffect(() => {
    const locIds = locationsKey ? locationsKey.split(",") : [];

    const emptyPrices: Record<string, number | ""> = Object.fromEntries(
      (currenciesKey ? currenciesKey.split(",") : []).map((code) => [code, ""]),
    );
    const emptyInventory = locIds.reduce<
      Record<
        string,
        { checked: boolean; quantity: number | ""; disabledToggle: boolean }
      >
    >((acc, locId) => {
      acc[locId] = { checked: false, quantity: "", disabledToggle: false };
      return acc;
    }, {});

    const existing = form.getValues("variants") ?? [];
    const existingByVariantId = new Map(
      existing.map((row) => [row.variant_id, row]),
    );

    const next: OfferVariantRow[] = [];
    for (const product of fetchedProducts ?? []) {
      for (const variant of product.variants ?? []) {
        if (!includesVariant(prefill, product.id ?? "", variant.id)) {
          continue;
        }
        const alreadyOffered =
          ((variant as { offers?: unknown[] | null }).offers?.length ?? 0) > 0;
        const previous = existingByVariantId.get(variant.id);
        if (previous) {
          // Merge in any newly-arrived currencies / locations the row
          // didn't know about (e.g. store data arrived after build).
          next.push({
            ...previous,
<<<<<<< HEAD
            // A row this form already saved stays locked even if the refetch
            // has not caught up, so a retry never sends it twice.
            already_offered: alreadyOffered || previous.already_offered === true,
=======
            shipping_profile_id:
              previous.shipping_profile_id || defaultShippingProfileId || "",
>>>>>>> origin/upstream/2.5.0-pin
            condition_id: previous.condition_id || defaultConditionId,
            leadtime_to_ship:
              previous.leadtime_to_ship === ""
                ? defaultLeadtime
                : previous.leadtime_to_ship,
            prices: { ...emptyPrices, ...(previous.prices ?? {}) },
            inventory: { ...emptyInventory, ...(previous.inventory ?? {}) },
          });
          continue;
        }
        next.push({
          variant_id: variant.id,
          product_id: product.id ?? "",
          product_title: product.title ?? "",
          variant_title: variant.title ?? variant.id,
          product_thumbnail: product.thumbnail ?? null,
          variant_sku: variant.sku ?? null,
          include: !alreadyOffered,
          already_offered: alreadyOffered,
          sku: variant.sku ?? "",
          shipping_profile_id: defaultShippingProfileId ?? "",
          condition_id: defaultConditionId,
          leadtime_to_ship: defaultLeadtime,
          prices: { ...emptyPrices },
          region_prices: {},
          inventory: { ...emptyInventory },
          additional_data: { ...rowAdditionalDataDefaults },
        });
      }
    }

    const prev = form.getValues("variants") ?? [];
    if (JSON.stringify(prev) !== JSON.stringify(next)) {
      form.setValue("variants", next, { shouldDirty: false });
    }
  }, [
    selectedProductIdsKey,
    fetchedProducts,
    currenciesKey,
    locationsKey,
    defaultConditionId,
    defaultShippingProfileId,
    defaultLeadtime,
    rowAdditionalDataDefaults,
    form,
    prefill,
  ]);

  const handleSubmit = form.handleSubmit(async (values) => {
    const variants = values.variants ?? [];

    if (variants.length === 0) {
      return;
    }

    if (!currencies.length) {
      toast.error(t("offers.validation.noCurrencies"));
      return;
    }

    // The rows are the ones the producer ticked (`isRowOffered`), not the ones
    // that happen to carry a price as upstream reads them (#1522): a ticked
    // row without a price is an error here, never a silent skip.
    const offeredIndexes = variants
      .map((row, index) => (isRowOffered(row) ? index : -1))
      .filter((index) => index >= 0);

    if (!offeredIndexes.length) {
      toast.error(t("offers.validation.selectAtLeastOneVariant"));
      return;
    }

    let hasValidationError = false;
    let missingHiddenShippingProfile = false;
    const skuSeen = new Map<string, number>();
    for (const i of offeredIndexes) {
      const row = variants[i];

<<<<<<< HEAD
=======
      if (!variantRowHasPrice(row, currencies)) {
        if (variantRowHasPartialInput(row, defaultShippingProfileId)) {
          form.setError(`variants.${i}.prices.${currencies[0]}`, {
            type: "manual",
            message: t("offers.validation.priceRequired"),
          });
          hasValidationError = true;
        }
        continue;
      }

>>>>>>> origin/upstream/2.5.0-pin
      const sku = (row.sku ?? "").trim();
      if (!sku) {
        form.setError(`variants.${i}.sku`, {
          type: "manual",
          message: t("offers.validation.skuRequired"),
        });
        hasValidationError = true;
      } else if (skuSeen.has(sku)) {
        form.setError(`variants.${i}.sku`, {
          type: "manual",
          message: t("offers.validation.duplicateSku"),
        });
        hasValidationError = true;
      } else {
        skuSeen.set(sku, i);
      }

      if (!row.shipping_profile_id) {
        if (shippingProfileHidden) {
          missingHiddenShippingProfile = true;
        } else {
          form.setError(`variants.${i}.shipping_profile_id`, {
            type: "manual",
            message: t("offers.validation.shippingProfileRequired"),
          });
        }
        hasValidationError = true;
      }

      if (!variantRowHasPrice(row, currencies)) {
        form.setError(`variants.${i}.prices.${currencies[0]}`, {
          type: "manual",
          message: t("offers.validation.priceRequired"),
        });
        hasValidationError = true;
      }
    }

    if (missingHiddenShippingProfile) {
      toast.error(t("offers.validation.defaultShippingProfileMissing"));
    }
    if (hasValidationError) return;

    setIsSubmitting(true);

    const rows: { row: OfferVariantRow; index: number; sku: string }[] =
      offeredIndexes.map((index) => ({
        row: variants[index],
        index,
        sku: (variants[index].sku ?? "").trim(),
      }));

    const items = rows.map(({ row, index, sku }) => {
      // One price per currency the store's regions use, and one per region
      // where the producer typed a regional price (upstream #1665). A blank
      // cell is no price; the validation loop above has made sure at least one
      // cell of the row is positive, and the backend rejects anything else.
      const prices: {
        amount: number;
        currency_code: string;
        rules?: Record<string, string>;
      }[] = [];
      for (const code of currencies) {
        const amount = numericOrZero(row.prices?.[code]);
        if (amount <= 0) continue;
        prices.push({ amount, currency_code: code });
      }
      for (const region of regions) {
        const amount = numericOrZero(row.region_prices?.[region.id]);
        if (amount <= 0) continue;
        prices.push({
          amount,
          currency_code: region.currency_code,
          rules: { region_id: region.id },
        });
      }

      const stock_levels: { location_id: string; stocked_quantity: number }[] = [];
      for (const [locationId, level] of Object.entries(
        stockHidden ? {} : (row.inventory ?? {}),
      )) {
        if (!level?.checked) continue;
        stock_levels.push({
          location_id: locationId,
          stocked_quantity: numericOrZero(level.quantity),
        });
      }

      return {
<<<<<<< HEAD
        index,
        payload: {
          sku,
          variant_id: row.variant_id,
          shipping_profile_id: row.shipping_profile_id,
          ...(row.condition_id ? { condition_id: row.condition_id } : {}),
          ...(row.leadtime_to_ship !== "" && row.leadtime_to_ship !== undefined
            ? { leadtime_to_ship: Number(row.leadtime_to_ship) }
            : {}),
          prices,
          inventory_items: [
            {
              title: row.variant_title,
              stock_levels,
            },
          ],
          ...(row.additional_data && Object.keys(row.additional_data).length
            ? { additional_data: row.additional_data }
            : {}),
        },
=======
        sku,
        variant_id: row.variant_id,
        shipping_profile_id: row.shipping_profile_id,
        ...(row.condition_id ? { condition_id: row.condition_id } : {}),
        ...(row.leadtime_to_ship !== "" && row.leadtime_to_ship !== undefined
          ? { leadtime_to_ship: Number(row.leadtime_to_ship) }
          : {}),
        ...(stockHidden ? { manage_inventory: false } : {}),
        prices,
        inventory_items: [
          {
            title: row.variant_title,
            ...(stockHidden ? {} : { stock_levels }),
          },
        ],
        ...(row.additional_data && Object.keys(row.additional_data).length
          ? { additional_data: row.additional_data }
          : {}),
>>>>>>> origin/upstream/2.5.0-pin
      };
    });

    try {
      // In parts: one request for every ticked row was refused outright once
      // a producer priced more than the backend's per-request cap.
      const { sent, failed, error } = await submitInChunks(items, (part) =>
        bulkCreateOffers({
          offers: part.map((item) => item.payload),
        } as Parameters<typeof bulkCreateOffers>[0]),
      );

      // A saved row is an offer now: show it the way the form shows a variant
      // the store already sells (unticked, locked), so a retry never sends it
      // twice.
      for (const item of sent) {
        form.setValue(`variants.${item.index}.already_offered`, true);
        form.setValue(`variants.${item.index}.include`, false);
      }

      if (!failed) {
        toast.success(t("offers.create.successToast"));
        handleSuccess("/offers");
        return;
      }

      const message =
        error instanceof Error ? error.message : t("general.unknownError");
      const failedIndexes = new Set(failed.map((item) => item.index));
      const attributed = attachErrorToRow(
        message,
        rows.filter((r) => failedIndexes.has(r.index)),
        form,
      );
      if (sent.length > 0) {
        toast.error(
          t("offers.create.partiallySaved", {
            saved: sent.length,
            total: items.length,
            message,
          }),
        );
      } else if (!attributed) {
        toast.error(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  });

  const tabs = useMemo(
    () => [
      <CreateOfferCatalogueTab key="catalogue" />,
      <CreateOfferStockLevelsAndPricesTab key="stockLevelsAndPrices" />,
    ],
    [],
  );

  return (
    <TabbedForm
      model="offer"
      zone="create"
      form={form}
      onSubmit={handleSubmit}
      isLoading={isSubmitting}
      footer={({ isLastTab, onNext, isLoading }) => (
        <div className="flex items-center justify-end gap-x-2">
          <RouteFocusModal.Close asChild>
            <Button variant="secondary" size="small">
              {t("actions.cancel")}
            </Button>
          </RouteFocusModal.Close>
          {isLastTab ? (
            <Button
              key="publish-button"
              type="submit"
              variant="primary"
              size="small"
              isLoading={isLoading}
              disabled={columnDefaults.isLoading}
              data-testid="offer-create-publish"
            >
              {t("offers.create.publish")}
            </Button>
          ) : (
            <Button
              key="next-button"
              type="button"
              variant="primary"
              size="small"
              onClick={() => onNext()}
              disabled={(form.watch("selected_product_ids")?.length ?? 0) === 0}
            >
              {t("actions.continue")}
            </Button>
          )}
        </div>
      )}
    >
      {tabs}
    </TabbedForm>
  );
};
