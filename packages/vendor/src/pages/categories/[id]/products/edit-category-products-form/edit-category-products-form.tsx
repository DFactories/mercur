import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { isForbidden, SectionNoAccess } from "@mercurjs/dashboard-shared"

import { Button, Checkbox, Hint, Tooltip, toast } from "@medusajs/ui"
import {
  OnChangeFn,
  RowSelectionState,
  createColumnHelper,
} from "@tanstack/react-table"
import { useCallback, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  RouteFocusModal,
  useRouteModal,
} from "@components/modals"
import { _DataTable } from "@components/table/data-table"
import { KeyboundForm } from "@components/utilities/keybound-form"
import { useUpdateProductCategoryProducts } from "@hooks/api/categories"
import { useProducts } from "@hooks/api/products"
import { useProductTableColumns } from "@hooks/table/columns/use-product-table-columns"
import { useProductTableFilters } from "@hooks/table/filters/use-product-table-filters"
import { useProductTableQuery } from "@hooks/table/query/use-product-table-query"
import { useDataTable } from "@hooks/use-data-table"
import { canLinkProduct, isQueuedForReview } from "@lib/product-change"
import { ExtendedAdminProduct } from "@custom-types/products"

type EditCategoryProductsFormProps = {
  categoryId: string
  products?: Pick<ExtendedAdminProduct, "id">[]
}

const EditCategoryProductsSchema = z.object({
  product_ids: z.array(z.string()),
})

const PAGE_SIZE = 50
const PREFIX = "p"

export const EditCategoryProductsForm = ({
  categoryId,
  products = [],
}: EditCategoryProductsFormProps) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()

  const [selection, setSelection] = useState<RowSelectionState>(
    products.reduce((acc, p) => {
      acc[p.id!] = true
      return acc
    }, {} as RowSelectionState)
  )

  const form = useForm<z.infer<typeof EditCategoryProductsSchema>>({
    defaultValues: {
      product_ids: [],
    },
    resolver: zodResolver(EditCategoryProductsSchema),
  })

  const updater: OnChangeFn<RowSelectionState> = (newSelection) => {
    const value =
      typeof newSelection === "function"
        ? newSelection(selection)
        : newSelection

    form.setValue("product_ids", Object.keys(value), {
      shouldDirty: true,
      shouldTouch: true,
    })

    setSelection(value)
  }

  const { searchParams, raw } = useProductTableQuery({
    pageSize: PAGE_SIZE,
    prefix: PREFIX,
  })

  const {
    products: data,
    count,
    isPending,
    isError,
    error,
  } = useProducts({
    ...searchParams,
  })

  const isInCategory = useCallback(
    (id: string) => products.some((p) => p.id === id),
    [products]
  )
  const columns = useColumns(isInCategory)
  const filters = useProductTableFilters(["categories"])

  const { table } = useDataTable({
    data,
    columns,
    getRowId: (original) => original.id,
    count,
    pageSize: PAGE_SIZE,
    prefix: PREFIX,
<<<<<<< HEAD
    // Only a product this store may change joins the category.
    enableRowSelection: (row) =>
      !isInCategory(row.original.id) && row.original.is_editable !== false,
=======
    enableRowSelection: (row) =>
      !products.some((p) => p.id === row.original.id) &&
      canLinkProduct(row.original),
>>>>>>> origin/dfactories/2.3.1
    enablePagination: true,
    rowSelection: {
      state: selection,
      updater,
    },
    meta: {
      productIds: products.map((p) => p.id),
    },
  })

  const { mutateAsync, isPending: isMutating } =
    useUpdateProductCategoryProducts(categoryId)

  const handleSubmit = form.handleSubmit(async (data) => {
<<<<<<< HEAD
    // The products already in the category are selected too, and may be
    // another store's: sending them refused the whole save.
    const add = data.product_ids.filter((id) => !isInCategory(id))

    await mutateAsync(
      {
        add,
=======
    // The category's own products are ticked from the start: sending them again
    // would ask to put back a product the store has asked to move elsewhere.
    const added = data.product_ids.filter(
      (id) => !products.some((p) => p.id === id)
    )
    await mutateAsync(
      {
        add: added,
>>>>>>> origin/dfactories/2.3.1
      },
      {
        onSuccess: (response) => {
          toast.success(
<<<<<<< HEAD
            t("categories.products.add.successToast", {
              count: add.length,
            })
=======
            isQueuedForReview(response)
              ? t("products.edit.requestSuccessToast")
              : t("categories.products.add.successToast", {
                  count: added.length,
                })
>>>>>>> origin/dfactories/2.3.1
          )

          handleSuccess()
        },
        onError: (error) => {
          toast.error(error.message)
        },
      }
    )
  })

  if (isError) {
    if (isForbidden(error)) {
      return (
        <>
          <RouteFocusModal.Header />
          <RouteFocusModal.Body>
            <SectionNoAccess />
          </RouteFocusModal.Body>
        </>
      )
    }
    throw error
  }

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex h-full flex-col overflow-hidden"
      >
        <RouteFocusModal.Header>
          <div className="flex items-center justify-end gap-x-2">
            {form.formState.errors.product_ids && (
              <Hint variant="error">
                {form.formState.errors.product_ids.message}
              </Hint>
            )}
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteFocusModal.Close>
            <Button size="small" type="submit" isLoading={isMutating}>
              {t("actions.save")}
            </Button>
          </div>
        </RouteFocusModal.Header>
        <RouteFocusModal.Body className="size-full overflow-hidden">
          <_DataTable
            table={table}
            columns={columns}
            pageSize={PAGE_SIZE}
            count={count}
            queryObject={raw}
            filters={filters}
            orderBy={[
              { key: "title", label: t("fields.title") },
              { key: "created_at", label: t("fields.createdAt") },
              { key: "updated_at", label: t("fields.updatedAt") },
            ]}
            prefix={PREFIX}
            isLoading={isPending}
            layout="fill"
            pagination
            search="autofocus"
          />
        </RouteFocusModal.Body>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}

const columnHelper = createColumnHelper<ExtendedAdminProduct>()

const useColumns = (isInCategory: (id: string) => boolean) => {
  const { t } = useTranslation()
  const base = useProductTableColumns()

  return useMemo(
    () => [
      columnHelper.display({
        id: "select",
        header: ({ table }) => {
          return (
            <Checkbox
              checked={
                table.getIsSomePageRowsSelected()
                  ? "indeterminate"
                  : table.getIsAllPageRowsSelected()
              }
              onCheckedChange={(value) =>
                table.toggleAllPageRowsSelected(!!value)
              }
            />
          )
        },
<<<<<<< HEAD
        cell: ({ row }) => {
          const isPreSelected = isInCategory(row.original.id)
=======
        cell: ({ row, table }) => {
          const { productIds } = table.options.meta as { productIds: string[] }
          const isPreSelected = productIds.includes(row.original.id)
          const isLocked = !isPreSelected && !row.getCanSelect()
>>>>>>> origin/dfactories/2.3.1
          const isSelected = row.getIsSelected() || isPreSelected

          const Component = (
            <Checkbox
              checked={isSelected}
<<<<<<< HEAD
              disabled={!row.getCanSelect()}
=======
              disabled={isPreSelected || isLocked}
>>>>>>> origin/dfactories/2.3.1
              onCheckedChange={(value) => row.toggleSelected(!!value)}
              onClick={(e) => {
                e.stopPropagation()
              }}
            />
          )

          if (isPreSelected || isLocked) {
            return (
              <Tooltip
                content={t(
                  isPreSelected
                    ? "categories.products.add.disabledTooltip"
                    : "products.linkLocked"
                )}
                side="right"
              >
                {Component}
              </Tooltip>
            )
          }

          return Component
        },
      }),
      ...base,
    ],
    [t, base, isInCategory]
  )
}
