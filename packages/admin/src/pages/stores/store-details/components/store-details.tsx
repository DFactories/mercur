import { ReactNode, useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { CORE_LAYOUT_IDS } from "@mercurjs/dashboard-sdk";
import {
  LayoutComposer,
  useLinkQuery,
  usePermissions,
  useWidgetTabs,
  type WidgetTab,
} from "@mercurjs/dashboard-shared";

import { TwoColumnPageSkeleton } from "../../../../components/common/skeleton";
import { useSeller } from "@/hooks/api";
import { SellerStatus } from "@mercurjs/types";

import { STORE_DETAIL_FIELDS } from "../loader";
import { StoreGeneralSection } from "./store-general-section";
import { StorePaymentDetailsSection } from "./store-payment-details-section";
import { StoreCompanyDetailsSection } from "./store-company-details-section";
import { StoreConfigurationSection } from "./store-configuration-section";
import { StoreAddressSection } from "./store-address-section";
import { StorePayoutAccountSection } from "./store-payout-account-section";
import { StoreRegionsSection } from "./store-regions-section";
import { StoreMembersSection } from "./store-members-section";
import { StoreDocumentsSection } from "./store-documents-section";
import { StoreRequestSection } from "./store-request-section";
import { StoreOrdersSection } from "./store-orders-section";
import {
  resolveActiveTab,
  visibleStoreTabs,
  type StoreTab,
} from "./store-detail-tabs";
import { StoreOffersSection } from "./store-offers-section";
import { PayoutsSection } from "../../../payouts/common/components/payouts-section";

type Tab = {
  id: string;
  label: string;
  content: ReactNode;
};

const TabBar = ({
  tabs,
  activeTab,
  onTabChange,
}: {
  tabs: Tab[];
  activeTab?: string;
  onTabChange: (tab: string) => void;
}) => {
  const { t } = useTranslation();

  return (
    <div
      role="tablist"
      aria-label={t("stores.domain")}
      className="mt-1 flex flex-wrap items-center gap-x-2"
      data-testid="store-detail-tabs"
    >
      {tabs.map(({ id, label }) => {
        const isActive = activeTab === id;

        return (
          <button
            key={id}
            type="button"
            onClick={() => onTabChange(id)}
            role="tab"
            aria-selected={isActive}
            aria-controls={`store-detail-tab-panel-${id}`}
            id={`store-detail-tab-${id}`}
            data-testid={`store-detail-tab-${id}`}
            className={`txt-compact-small-plus rounded-full px-3 py-1.5 transition-colors ${
              isActive
                ? "border-ui-border-base bg-ui-bg-base shadow-borders-base text-ui-fg-base"
                : "text-ui-fg-subtle hover:text-ui-fg-base"
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
};

export const StoreDetailPage = () => {
  const { id } = useParams();
  const { t } = useTranslation();
  const [selectedTab, setActiveTab] = useState("orders");
  const { can } = usePermissions();
  const customTabs = useWidgetTabs("stores.detail.tabs");

  const query = useLinkQuery("seller", STORE_DETAIL_FIELDS);
  const { seller, isLoading, isError, error } = useSeller(id!, query);

  if (isLoading || !seller) {
    return <TwoColumnPageSkeleton mainSections={3} sidebarSections={4} />;
  }

  if (isError) {
    throw error;
  }

  const toTab = ({ id, label, Component }: WidgetTab): Tab => ({
    id,
    label: t(label, { defaultValue: label }),
    content: <Component data={seller} />,
  });

  const tabContent: Record<StoreTab, Omit<Tab, "id">> = {
    orders: {
      label: t("orders.domain"),
      content: <StoreOrdersSection sellerId={seller.id} />,
    },
    offers: {
      label: t("offers.domain"),
      content: <StoreOffersSection sellerId={seller.id} />,
    },
    payouts: {
      label: t("payouts.domain"),
      content: (
        <PayoutsSection
          scope={{ seller_id: seller.id }}
          prefix="store-payouts"
          data-testid="store-payouts-section"
        />
      ),
    },
    users: {
      label: t("users.domain"),
      content: <StoreMembersSection sellerId={seller.id} />,
    },
    timeOff: {
      label: t("store.timeOff.header"),
      content: <StoreConfigurationSection seller={seller} />,
    },
  };

  const tabs: Tab[] = [
    ...customTabs.before.map(toTab),
    ...visibleStoreTabs((permission) => can(permission)).map((id) => ({
      id,
      ...tabContent[id],
    })),
    ...customTabs.after.map(toTab),
  ];
  const activeId = resolveActiveTab(
    selectedTab,
    tabs.map((tab) => tab.id)
  );
  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0];

  return (
<<<<<<< HEAD
    <TwoColumnPage data={seller} hasOutlet data-testid="store-detail-page">
      <TwoColumnPage.Main>
        <WidgetZone id="stores.detail.main" data={seller}>
        {seller.status === SellerStatus.PENDING_APPROVAL &&
          !seller.approved_at &&
          !seller.rejected_at && (
            <StoreRequestSection seller={seller} />
          )}
        <StoreGeneralSection seller={seller} />
        <TabBar tabs={tabs} activeTab={activeTab.id} onTabChange={setActiveTab} />
        <div
          key={activeTab.id}
          role="tabpanel"
          id={`store-detail-tab-panel-${activeTab.id}`}
          aria-labelledby={`store-detail-tab-${activeTab.id}`}
        >
          {activeTab.content}
        </div>
        </WidgetZone>
      </TwoColumnPage.Main>
      <TwoColumnPage.Sidebar>
        <WidgetZone id="stores.detail.side" data={seller}>
          <StoreAddressSection seller={seller} />
          <StoreRegionsSection seller={seller} />
          <StoreCompanyDetailsSection seller={seller} />
          <StorePaymentDetailsSection seller={seller} />
          <StoreDocumentsSection seller={seller} />
          {/* It reads /admin/payout-accounts, which asks `payouts:view`. */}
          {can("payouts") && (
            <StorePayoutAccountSection sellerId={seller.id} />
          )}
        </WidgetZone>
      </TwoColumnPage.Sidebar>
    </TwoColumnPage>
=======
    <LayoutComposer
      widgetsZonePrefix="stores.detail"
      preferredLayoutId={CORE_LAYOUT_IDS.TWO_COLUMN}
      data={seller}
      data-testid="store-detail-page"
      sections={{
        main: (
          <>
            {seller.status === SellerStatus.PENDING_APPROVAL &&
              !seller.approved_at &&
              !seller.rejected_at && (
                <LayoutComposer.Entry id="StoreRequestSection">
                  <StoreRequestSection seller={seller} />
                </LayoutComposer.Entry>
              )}
            <LayoutComposer.Entry id="StoreGeneralSection">
              <StoreGeneralSection seller={seller} />
            </LayoutComposer.Entry>
            <LayoutComposer.Entry id="StoreTabsSection">
              <TabBar
                tabs={tabs}
                activeTab={activeTab.id}
                onTabChange={setActiveTab}
              />
              <div
                key={activeTab.id}
                role="tabpanel"
                id={`store-detail-tab-panel-${activeTab.id}`}
                aria-labelledby={`store-detail-tab-${activeTab.id}`}
              >
                {activeTab.content}
              </div>
            </LayoutComposer.Entry>
          </>
        ),
        side: (
          <>
            <LayoutComposer.Entry id="StoreAddressSection">
              <StoreAddressSection seller={seller} />
            </LayoutComposer.Entry>
            <LayoutComposer.Entry id="StoreRegionsSection">
              <StoreRegionsSection seller={seller} />
            </LayoutComposer.Entry>
            <LayoutComposer.Entry id="StoreCompanyDetailsSection">
              <StoreCompanyDetailsSection seller={seller} />
            </LayoutComposer.Entry>
            <LayoutComposer.Entry id="StorePaymentDetailsSection">
              <StorePaymentDetailsSection seller={seller} />
            </LayoutComposer.Entry>
            <LayoutComposer.Entry id="StorePayoutAccountSection">
              <StorePayoutAccountSection sellerId={seller.id} />
            </LayoutComposer.Entry>
          </>
        ),
      }}
    />
>>>>>>> origin/upstream/2.5.0-pin
  );
};
