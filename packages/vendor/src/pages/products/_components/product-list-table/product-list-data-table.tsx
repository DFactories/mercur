import { toast, usePrompt } from "@medusajs/ui";
import { keepPreviousData } from "@tanstack/react-query";
import { createColumnHelper, type ColumnDef } from "@tanstack/react-table";
import {
  mergeListFilters,
  useExtendableTable,
} from "@mercurjs/dashboard-shared";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useLoaderData } from "react-router-dom";
import { PencilSquare, Tag, Trash } from "@medusajs/icons";

import { ExtendedAdminProduct } from "@custom-types/products";
import type { productListLoader } from "../../list-loader";
import { ActionMenu } from "@components/common/action-menu";
import { ProductChangeGate } from "@components/common/product-change-gate";
import { _DataTable } from "@components/table/data-table";
import { useDeleteProduct, useProducts } from "@hooks/api/products";
import { canChangeProduct, isQueuedForReview } from "@lib/product-change";
import { useProductTableColumns } from "@hooks/table/columns/use-product-table-columns";
import { useProductTableFilters } from "@hooks/table/filters/use-product-table-filters";
import { useProductTableQuery } from "@hooks/table/query/use-product-table-query";
import { useDataTable } from "@hooks/use-data-table";
import { loaderInitialData } from "@hooks/table/use-loader-initial-data";

export const PAGE_SIZE = 10;

const PENDING_CHANGE_ROW =
  "[&>td]:!bg-ui-tag-orange-bg [&:hover>td]:!bg-ui-tag-orange-bg-hover";

export const ProductListDataTable = () => {
  const { t } = useTranslation();

  const { searchParams, raw } = useProductTableQuery({
    pageSize: PAGE_SIZE,
    mine: true,
  });

  const loaderData = useLoaderData() as
    | Awaited<ReturnType<typeof productListLoader>>
    | undefined;

  // Gating on `offset` alone was not enough: a filter applied on page one left
  // `offset` absent, so the unfiltered prefetch seeded the filtered query key
  // and staleTime suppressed the fetch. See `loaderInitialData`.
  const initialData = loaderInitialData(raw, loaderData);

  const { products, count, isLoading, isError, error } = useProducts(
    searchParams,
    {
      initialData,
      placeholderData: keepPreviousData,
    },
  );

  const baseFilters = useProductTableFilters(undefined, { mine: true });
  const { columns, filters: extFilters } = useColumns();
  const filters = useMemo(
    () => mergeListFilters(baseFilters, extFilters),
    [baseFilters, extFilters],
  );

  const { table } = useDataTable({
    data: products,
    columns,
    count,
    enablePagination: true,
    pageSize: PAGE_SIZE,
    getRowId: (row) => row?.id || "",
  });

  if (isError) {
    throw error;
  }

  return (
    <_DataTable
      table={table}
      columns={columns}
      count={count}
      pageSize={PAGE_SIZE}
      filters={filters}
      search
      pagination
      isLoading={isLoading}
      queryObject={raw}
      navigateTo={(row) => `${row.original.id}`}
      getRowClassName={(row) =>
        (row.original as { pending_change?: { id: string } | null })
          .pending_change
          ? PENDING_CHANGE_ROW
          : undefined
      }
      orderBy={[
        { key: "title", label: t("fields.title") },
        {
          key: "created_at",
          label: t("fields.createdAt"),
        },
        {
          key: "updated_at",
          label: t("fields.updatedAt"),
        },
      ]}
      defaultOrderBy="-created_at"
      noRecords={{
        icon: <Tag className="text-ui-fg-subtle" />,
        title: t("products.list.noRecordsTitle"),
        message: t("products.list.noRecordsMessage"),
        action: {
          to: "create",
          label: t("actions.create"),
          permission: "products:edit",
        },
      }}
    />
  );
};

const ProductActions = ({ product }: { product: ExtendedAdminProduct }) => {
  const { t } = useTranslation();
  const prompt = usePrompt();
  const { mutateAsync } = useDeleteProduct(product.id);
  const lock = {
    disabled: !canChangeProduct(product),
    disabledTooltip: t("products.changeLocked"),
  };

  const handleDelete = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("products.deleteWarning", {
        title: product.title,
      }),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    });

    if (!res) {
      return;
    }

    await mutateAsync(undefined, {
      onSuccess: (response) => {
        if (isQueuedForReview(response)) {
          // A published product stays until an operator approves the delete.
          toast.success(t("products.toasts.delete.requested.header"), {
            description: t("products.toasts.delete.requested.description", {
              title: product.title,
            }),
          });
          return;
        }

        toast.success(t("products.toasts.delete.success.header"), {
          description: t("products.toasts.delete.success.description", {
            title: product.title,
          }),
        });
      },
      onError: (e) => {
        toast.error(t("products.toasts.delete.error.header"), {
          description: e.message,
        });
      },
      // Shown above; without this the rejection escaped as an uncaught promise.
    }).catch(() => undefined);
  };

  return (
<<<<<<< HEAD
    <ProductChangeGate product={product}>
      <ActionMenu
        groups={[
          {
            actions: [
              {
                icon: <PencilSquare />,
                permission: "products:edit",
                label: t("actions.edit"),
                to: `/products/${product.id}/edit`,
              },
            ],
          },
          {
            actions: [
              {
                icon: <Trash />,
                permission: "products:manage",
                label: t("actions.delete"),
                onClick: handleDelete,
              },
            ],
          },
        ]}
      />
    </ProductChangeGate>
=======
    <ActionMenu
      groups={[
        {
          actions: [
            {
              icon: <PencilSquare />,
              label: t("actions.edit"),
              ...lock,
              to: `/products/${product.id}/edit`,
            },
          ],
        },
        {
          actions: [
            {
              icon: <Trash />,
              label: t("actions.delete"),
              ...lock,
              onClick: handleDelete,
            },
          ],
        },
      ]}
    />
>>>>>>> origin/dfactories/2.3.1
  );
};

const columnHelper = createColumnHelper<ExtendedAdminProduct>();

const useColumns = () => {
  const base = useProductTableColumns();
  const { columns: extended, filters } = useExtendableTable<ExtendedAdminProduct>(
    {
      model: "product",
      columns: base as unknown as ColumnDef<ExtendedAdminProduct, unknown>[],
    },
  );

  const columns = useMemo(
    () => [
      ...extended,
      columnHelper.display({
        id: "actions",
        cell: ({ row }) => {
          return <ProductActions product={row.original} />;
        },
      }),
    ],
    [extended],
  );

  return { columns, filters };
};
