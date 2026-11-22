import { zodResolver } from "@hookform/resolvers/zod"
import { HttpTypes } from "@medusajs/types"
import { Button, toast } from "@medusajs/ui"
import { ColumnDef } from "@tanstack/react-table"
import { useCallback, useMemo } from "react"
import { Resolver, useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"
import {
  buildScopedAdditionalData,
  isForbidden,
  refineAdditionalData,
  SectionNoAccess,
  useCan,
  useExtendableGrid,
  useExtension,
} from "@mercurjs/dashboard-shared"
import { z } from "zod"

import { Thumbnail } from "../../../../components/common/thumbnail"
import {
  createDataGridExtensionColumn,
  createDataGridHelper,
  createDataGridPriceColumns,
  DataGrid,
} from "../../../../components/data-grid"
import { RouteFocusModal, useRouteModal } from "../../../../components/modals"
import { KeyboundForm } from "../../../../components/utilities/keybound-form"
import { usePricePreferences } from "../../../../hooks/api/price-preferences"
import { useProduct, productsQueryKeys } from "../../../../hooks/api/products"
import { offerQueryKeys } from "../../../../hooks/api/offers"
import { sdk } from "../../../../lib/client"
import { queryClient } from "../../../../lib/query-client"
import { OFFER_PRODUCT_DETAIL_FIELDS } from "../../common/constants"
import { translateApiError } from "../../../../i18n/api-error-translator"
import { castNumber } from "../../../../lib/cast-number"
import { useSellerCurrencies } from "../../common/use-seller-currencies"
import {
  buildPricePayload,
  buildRows,
  EditPriceRow,
  PriceProduct,
  Region,
} from "./utils"

type FormValues = { rows: EditPriceRow[] }

const GRID_ZONE = "edit-price"
const LOCKED_COLUMN_IDS = ["title"]
const ROWS_SCHEMA = z
  .object({ rows: z.array(z.object({}).passthrough()) })
  .passthrough()

/**
 * A blank cell is "no price", not "free". Coercing it to `0` is how unpriced
 * offers reached the storefront and printed «۰ تومان» on every card; the
 * backend now rejects a non-positive amount outright, which turned the same
 * mistake into a half-saved grid — see the submit handler.
 */
const parsePrice = (v: number | string | undefined | null): number | null => {
  if (v === "" || v === null || v === undefined) {
    return null
  }
  // castNumber: a decimal comma is a decimal point (upstream #1520).
  const parsed = castNumber(v)
  return Number.isFinite(parsed) ? parsed : null
}

const rowPath = (row: EditPriceRow & { __formIndex?: number }) =>
  `rows.${row.__formIndex}`

const columnHelper = createDataGridHelper<EditPriceRow, FormValues>()

const useColumns = ({
  currencies,
  regions,
  pricePreferences,
}: {
  currencies: string[]
  regions: Region[]
  pricePreferences?: HttpTypes.AdminPricePreference[]
}) => {
  const { t } = useTranslation()

  return useMemo(() => {
    const cellCurrencies = Array.from(
      new Set([...currencies, ...regions.map((r) => r.currency_code)]),
    )

    return [
      columnHelper.column({
        id: "title",
        header: t("fields.title"),
        cell: (context) => {
          const entity = context.row.original
          return (
            <DataGrid.ReadonlyCell context={context}>
              <div className="flex h-full w-full items-center gap-x-2 overflow-hidden">
                <Thumbnail src={entity.product_thumbnail ?? null} />
                <span className="truncate" title={entity.variant_title}>
                  {entity.variant_title}
                </span>
              </div>
            </DataGrid.ReadonlyCell>
          )
        },
        disableHiding: true,
      }),
      ...createDataGridPriceColumns<EditPriceRow, FormValues>({
        currencies,
        pricePreferences: pricePreferences ?? [],
        getFieldName: (context, value) =>
          `rows.${context.row.index}.prices.${value}`,
        t,
      }),
      ...createDataGridPriceColumns<EditPriceRow, FormValues>({
        currencies: cellCurrencies,
        regions,
        pricePreferences: pricePreferences ?? [],
        getFieldName: (context, value) =>
          `rows.${context.row.index}.region_prices.${value}`,
        t,
      }).filter((column) => column.id?.startsWith("region_prices")),
    ]
  }, [t, currencies, regions, pricePreferences])
}

const EditPriceGrid = ({
  product,
  productId,
  currencies,
  regions,
}: {
  product: PriceProduct
  productId: string
  currencies: string[]
  regions: Region[]
}) => {
  const { t } = useTranslation()
  const { handleSuccess, setCloseOnEscape } = useRouteModal()
  const canViewPricePreferences = useCan("price_preferences")
  const { price_preferences: pricePreferences } = usePricePreferences(
    {},
    { enabled: canViewPricePreferences }
  )

  const extension = useExtension()
  const offersById = useMemo(
    () =>
      new Map(
        (product.variants ?? []).flatMap((variant) =>
          ((variant as { offers?: { id: string }[] | null }).offers ?? []).map(
            (offer) => [offer.id, offer] as const,
          ),
        ),
      ),
    [product],
  )

  const scope = useMemo(
    () => ({
      model: "offer",
      zone: GRID_ZONE,
      exactTab: true,
      builtInFieldIds: LOCKED_COLUMN_IDS,
    }),
    [],
  )
  const rowSchema = useMemo(
    () => buildScopedAdditionalData(extension, scope).schema,
    [extension, scope],
  )

  const rows = useMemo(
    () =>
      buildRows(product, currencies, regions).map((row, index) => ({
        ...row,
        __formIndex: index,
        additional_data: buildScopedAdditionalData(
          extension,
          scope,
          offersById.get(row.offer_id),
        ).defaults,
      })),
    [product, currencies, regions, extension, scope, offersById],
  )

  const form = useForm<FormValues>({
    defaultValues: { rows },
    // The grid's own cells are unvalidated; only custom-field cells are checked.
    resolver: zodResolver(
      refineAdditionalData(ROWS_SCHEMA, {
        rows: { path: "rows", schema: rowSchema },
      }),
    ) as unknown as Resolver<FormValues>,
  })
  const baseColumns = useColumns({ currencies, regions, pricePreferences })
  const createColumn = useCallback(
    createDataGridExtensionColumn<EditPriceRow, FormValues>,
    [],
  )
  const columns = useExtendableGrid<EditPriceRow>({
    model: "offer",
    zone: GRID_ZONE,
    columns: baseColumns as ColumnDef<EditPriceRow, unknown>[],
    lockedColumnIds: LOCKED_COLUMN_IDS,
    getRowPath: rowPath,
    createColumn,
  })

  const handleSubmit = form.handleSubmit(async (values) => {
    // Validate the WHOLE grid before a single request goes out. Each row is its
    // own request (there is no batch offer-update route), so a row the backend
    // was always going to reject used to be discovered only after its siblings
    // had already been written — the vendor saw an error and a changed price at
    // the same time, with no way to tell which rows had landed.
    //
    // Only cells the producer TOUCHED are judged. A cell they cleared is a
    // mistake worth stopping on (an offer with no price cannot be sold, and the
    // blank used to be sent as `0`); a row that arrived empty and was left alone
    // is simply not part of this edit.
    const dirtyRows = form.formState.dirtyFields.rows ?? []
    // A row has one cell per currency of the store's regions and one per
    // region (upstream #1665); both kinds follow the same rule.
    const cells: ["prices" | "region_prices", string][] = [
      ...currencies.map((code) => ["prices", code] as ["prices", string]),
      ...regions.map(
        (region) => ["region_prices", region.id] as ["region_prices", string],
      ),
    ]
    const isDirty = (
      index: number,
      group: "prices" | "region_prices",
      key: string,
    ) => Boolean(dirtyRows[index]?.[group]?.[key])
    const isRowDirty = (index: number) =>
      cells.some(([group, key]) => isDirty(index, group, key)) ||
      Boolean(dirtyRows[index]?.additional_data)

    let invalid = false
    values.rows.forEach((row, index) => {
      for (const [group, key] of cells) {
        if (!isDirty(index, group, key)) {
          continue
        }
        const amount = parsePrice(row[group]?.[key])
        // A regional price may be cleared: the region then falls back to the
        // currency's price. A currency's own price may not.
        if (group === "region_prices" && amount === null) {
          continue
        }
        if (amount === null || amount <= 0) {
          form.setError(`rows.${index}.${group}.${key}`, {
            type: "manual",
            message: t("offers.validation.priceRequired"),
          })
          invalid = true
        }
      }
    })
    if (invalid) {
      return
    }

    const saved: string[] = []
    try {
      for (const [index, row] of values.rows.entries()) {
        // Untouched rows are not re-sent: re-posting an unchanged ladder is a
        // write that can fail, and a failed write on a row nobody edited is the
        // partial-save this whole path exists to avoid.
        if (!isRowDirty(index)) {
          continue
        }
        const prices = buildPricePayload(row, currencies, regions)
        if (!prices.length) {
          continue
        }
        await sdk.vendor.offers.$id.mutate({
          $id: row.offer_id,
          prices,
          ...(row.additional_data && Object.keys(row.additional_data).length
            ? { additional_data: row.additional_data }
            : {}),
        })
        saved.push(row.variant_title)
      }
      toast.success(t("offers.pricing.successToast"))
      handleSuccess()
    } catch (error) {
      // Say exactly how far it got. Silence here is what made the half-write
      // indistinguishable from a no-op.
      toast.error(
        saved.length
          ? t("offers.pricing.partialErrorToast", {
              message: translateApiError(error),
              saved: saved.join("، "),
            })
          : translateApiError(error),
      )
    } finally {
      await queryClient.invalidateQueries({ queryKey: offerQueryKeys.lists() })
      await queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })
    }
  })

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex h-full flex-col overflow-hidden"
        data-testid="offer-edit-price-form"
      >
        <RouteFocusModal.Header />
        <RouteFocusModal.Body className="flex-1 overflow-hidden p-0">
          <DataGrid
            columns={columns}
            data={rows}
            state={form}
            onEditingChange={(editing) => setCloseOnEscape(!editing)}
          />
        </RouteFocusModal.Body>
        <RouteFocusModal.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteFocusModal.Close>
            <Button
              size="small"
              type="submit"
              isLoading={form.formState.isSubmitting}
            >
              {t("actions.save")}
            </Button>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}

export const OfferEditPricePage = () => {
  const { id } = useParams()
  const { t } = useTranslation()
  const { product, isPending, isError, error } = useProduct(id!, {
    fields: OFFER_PRODUCT_DETAIL_FIELDS,
  })
  const {
    currencies,
    regions,
    isPending: isRegionsPending,
    isError: isRegionsError,
    error: regionsError,
  } = useSellerCurrencies()

  const forbidden = isError && isForbidden(error)

  if (isError && !forbidden) throw error
  if (isRegionsError) throw regionsError

  const ready = !isPending && !!product && !isRegionsPending

  return (
    <RouteFocusModal>
      <RouteFocusModal.Title asChild>
        <span className="sr-only">{t("offers.pricing.header")}</span>
      </RouteFocusModal.Title>
      <RouteFocusModal.Description asChild>
        <span className="sr-only">{t("offers.pricing.description")}</span>
      </RouteFocusModal.Description>
      {forbidden ? (
        <>
          <RouteFocusModal.Header />
          <RouteFocusModal.Body>
            <SectionNoAccess />
          </RouteFocusModal.Body>
        </>
      ) : (
        ready && (
          <EditPriceGrid
            product={product as PriceProduct}
            productId={id!}
            currencies={currencies}
            regions={regions}
          />
        )
      )}
    </RouteFocusModal>
  )
}

export const Component = OfferEditPricePage
