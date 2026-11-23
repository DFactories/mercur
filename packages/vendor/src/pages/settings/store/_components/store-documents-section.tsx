import { PencilSquare } from "@medusajs/icons";
import { Container, Heading, Text } from "@medusajs/ui";
import { useTranslation } from "react-i18next";

import { ActionMenu } from "@components/common/action-menu";
import { useStoreDocuments } from "@hooks/api";
import { StoreDocumentType } from "@lib/client";
import {
  SectionNoAccess,
  isForbidden,
  useCan,
} from "@mercurjs/dashboard-shared";
import { HttpTypes } from "@mercurjs/types";

type StoreDocumentsSectionProps = {
  seller: HttpTypes.StoreSellerResponse["seller"];
};

/**
 * DFACTORIES: the documents are private. `professional_details` only holds an
 * object key, which says whether a document exists; the link comes from
 * `/vendor/store-documents` as a short-lived URL. The host asks `store:edit`
 * on every verb there, so a seat without it is not sent to ask, and that seat,
 * like one the host refuses (403), is told it has no access: "not provided"
 * would be a statement about documents it was not allowed to ask about.
 */
export const StoreDocumentsSection = ({
  seller,
}: StoreDocumentsSectionProps) => {
  const { t } = useTranslation();
  const canEdit = useCan("store", "edit");
  const { store_documents, error } = useStoreDocuments({ enabled: canEdit });
  const refused = !canEdit || isForbidden(error);
  const details = seller.professional_details as
    | { business_license?: string | null; health_permit?: string | null }
    | null
    | undefined;
  const hasAny = !!details?.business_license || !!details?.health_permit;

  const renderRow = (label: string, type: StoreDocumentType) => {
    const doc = store_documents?.[type];
    return (
      <div className="text-ui-fg-subtle grid grid-cols-2 px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {label}
        </Text>
        {doc ? (
          <a
            href={doc.url}
            target="_blank"
            rel="noreferrer"
            className="text-ui-fg-interactive text-sm"
          >
            {t("store.documents.view")}
          </a>
        ) : details?.[type] ? (
          <Text size="small">{t("store.documents.provided")}</Text>
        ) : (
          <Text size="small" className="text-ui-fg-muted">
            {t("store.documents.notProvided")}
          </Text>
        )}
      </div>
    );
  };

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">{t("store.documents.header")}</Heading>
        <ActionMenu
          groups={[
            {
              actions: [
                {
                  permission: "store:edit",
                  label: hasAny
                    ? t("actions.edit")
                    : t("store.documents.upload"),
                  icon: <PencilSquare />,
                  to: "documents",
                },
              ],
            },
          ]}
        />
      </div>
      {refused ? (
        <SectionNoAccess />
      ) : (
        <>
          {renderRow(t("store.documents.businessLicense"), "business_license")}
          {renderRow(t("store.documents.healthPermit"), "health_permit")}
        </>
      )}
    </Container>
  );
};
