import { usePermissions } from "@mercurjs/dashboard-shared";
import { zodResolver } from "@hookform/resolvers/zod";
import i18n from "i18next";
import { Button, Input, Select, Text, toast } from "@medusajs/ui";
import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import * as zod from "zod";

import { Form } from "../../../../components/common/form";
import { RouteDrawer, useRouteModal } from "../../../../components/modals";
import { KeyboundForm } from "../../../../components/utilities/keybound-form";
import { useMembers } from "../../../../hooks/api/members";
import {
  useAddSellerMember,
  useInviteSellerMember,
  useSellerMembers,
} from "../../../../hooks/api/sellers";
import {
  iranMobileSchema,
  normalizeIranPhone as normalizePhone,
} from "@mercurjs/dashboard-shared";
import { SellerMemberDTO, SellerRole } from "@mercurjs/types";

const ROLE_OPTIONS = [
  {
    value: SellerRole.SELLER_ADMINISTRATION,
    labelKey: "users.roles.administration",
  },
  {
    value: SellerRole.INVENTORY_MANAGEMENT,
    labelKey: "users.roles.inventoryManagement",
  },
  {
    value: SellerRole.ORDER_MANAGEMENT,
    labelKey: "users.roles.orderManagement",
  },
  { value: SellerRole.ACCOUNTING, labelKey: "users.roles.accounting" },
  { value: SellerRole.SUPPORT, labelKey: "users.roles.support" },
  // Internal staff only, and offered here rather than in the vendor panel's
  // own invite form for that reason: assisted onboarding is something we do
  // to a producer's store, not something a producer hands out.
  {
    value: SellerRole.ASSISTED_OPERATOR,
    labelKey: "users.roles.assistedOperator",
  },
];

const InviteMemberSchema = zod.object({
  phone: iranMobileSchema(
    i18n.t("stores.members.addUser.validation.phoneInvalid"),
  ),
  role_id: zod
    .string()
    .min(1, { message: i18n.t("stores.members.addUser.validation.roleRequired") }),
});

type Member = {
  id: string;
  phone?: string | null;
};

export const InviteMemberForm = () => {
  const { t } = useTranslation();
  const { id } = useParams();
  const { handleSuccess } = useRouteModal();

  const form = useForm<zod.infer<typeof InviteMemberSchema>>({
    defaultValues: {
      phone: "",
      role_id: "",
    },
    mode: "onSubmit",
    reValidateMode: "onSubmit",
    resolver: zodResolver(InviteMemberSchema),
  });

  const phoneValue = form.watch("phone");

  const { can } = usePermissions();
  const canViewMembers = can("members");

  // Look up an existing member by phone so the operator can add them directly
  // instead of sending a fresh invite.
  const { members } = useMembers(
    { q: phoneValue || undefined, limit: 10 },
    { placeholderData: (prev: any) => prev, enabled: canViewMembers },
  );

  const { seller_members: currentMembers } = useSellerMembers(
    id!,
    {
      limit: 100,
      offset: 0,
    },
    { enabled: canViewMembers },
  );

  const existingMemberIds = useMemo(() => {
    const ids = new Set<string>();
    ((currentMembers as SellerMemberDTO[] | undefined) ?? []).forEach((sm) => {
      if (sm.member_id) {
        ids.add(sm.member_id);
      }
    });
    return ids;
  }, [currentMembers]);

  const { mutateAsync: inviteMember, isPending: isInviting } =
    useInviteSellerMember(id!);
  const { mutateAsync: addMember, isPending: isAdding } = useAddSellerMember(
    id!,
  );

  const isPending = isInviting || isAdding;

  const handleSubmit = form.handleSubmit(async (values) => {
    try {
      const matched = ((members as Member[] | undefined) ?? []).find(
        (m) =>
          m.phone &&
          normalizePhone(m.phone) === values.phone &&
          !existingMemberIds.has(m.id),
      );

      if (matched) {
        await addMember({
          member_id: matched.id,
          role_id: values.role_id as SellerRole,
        });
        toast.success(t("stores.members.addUser.addedToast"));
      } else {
        await inviteMember({
          phone: values.phone,
          role_id: values.role_id as SellerRole,
        });
        toast.success(t("stores.members.addUser.invitedToast"));
      }

      handleSuccess();
    } catch (error) {
      toast.error((error as Error).message);
    }
  });

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex flex-1 flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">
            {t("stores.members.addUser.hint")}
          </Text>
          <Form.Field
            control={form.control}
            name="phone"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>{t("fields.phone")}</Form.Label>
                <Form.Control>
<<<<<<< HEAD
                  <Input
                    {...field}
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    placeholder="09xxxxxxxxx"
                    autoComplete="off"
                  />
=======
                  <div className="relative">
                    <Input
                      {...field}
                      autoComplete="off"
                      onFocus={() => setSuggestionsOpen(true)}
                      onBlur={() => {
                        field.onBlur();
                        setTimeout(() => setSuggestionsOpen(false), 150);
                      }}
                    />
                    {suggestionsOpen && memberList.length > 0 && (
                      <div
                        className={clx(
                          "bg-ui-bg-base shadow-elevation-flyout border-ui-border-base absolute z-50 mt-1 flex max-h-60 w-full flex-col overflow-y-auto rounded-md border p-1",
                        )}
                      >
                        {memberList.map((member) => (
                          <button
                            key={member.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              field.onChange(member.email);
                              setSuggestionsOpen(false);
                            }}
                            className="hover:bg-ui-bg-base-hover text-ui-fg-base flex w-full items-center rounded-xs px-2 py-1.5 text-left text-sm"
                          >
                            {member.email}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
>>>>>>> origin/upstream/2.5.0-pin
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <Form.Field
            control={form.control}
            name="role_id"
            render={({ field: { onChange, ref, ...field } }) => (
              <Form.Item>
                <Form.Label>{t("fields.role")}</Form.Label>
                <Form.Control>
                  <Select {...field} onValueChange={onChange}>
                    <Select.Trigger ref={ref}>
                      <Select.Value placeholder={t("fields.selectPlaceholder")} />
                    </Select.Trigger>
                    <Select.Content>
                      {ROLE_OPTIONS.map((role) => (
                        <Select.Item key={role.value} value={role.value}>
                          {t(role.labelKey)}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary" type="button">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button size="small" type="submit" isLoading={isPending}>
              {t("actions.save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  );
};
