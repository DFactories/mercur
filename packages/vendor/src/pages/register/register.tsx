import { Children, ReactNode, useState } from "react"

import { Spinner } from "@medusajs/icons"
import { Button, Heading, Hint, Input, Text } from "@medusajs/ui"
import { FormExtensionZone, useExtendableForm } from "@mercurjs/dashboard-shared"
import { MercurFeatureFlags } from "@mercurjs/types"
import { Trans, useTranslation } from "react-i18next"
import { Link, Navigate, useNavigate } from "react-router-dom"
import config from "virtual:mercur/config"

import { AuthConsent } from "@components/common/auth-consent"
import { Form } from "@components/common/form"
import AvatarBox from "@components/common/logo-box/avatar-box"
import { PhoneAuthForm } from "@components/common/phone-auth-form/phone-auth-form"
import { AuthLayout } from "@components/layout/auth-layout"
import { useFeatureFlags, useSignUpWithEmailPass } from "@hooks/api"

import { RegisterSchema } from "./register-schema"

const REGISTER_DRAFT_KEY = "mercur_register_draft"

const RegisterLogo = () => {
  return <AvatarBox />
}

const RegisterHeader = () => {
  const { t } = useTranslation()

  return (
    <div className="mb-6 flex flex-col">
      <Heading>{t("register.title", { name: config.name ?? "Mercur" })}</Heading>
      <Text size="small" className="text-ui-fg-subtle">
        {t("register.hint", { name: config.name ?? "Mercur" })}
      </Text>
    </div>
  )
}

const RegisterForm = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [serverError, setServerError] = useState<string | null>(null)

  const form = useExtendableForm({
    schema: RegisterSchema,
    model: "member",
    zone: "register",
    mode: "onSubmit",
    reValidateMode: "onSubmit",
    defaultValues: {
      first_name: "",
      last_name: "",
      email: "",
      password: "",
    },
  })

  const { mutateAsync: signUp, isPending } = useSignUpWithEmailPass()

  const handleSubmit = form.handleSubmit(async ({ first_name, last_name, email, password, additional_data }) => {
    setServerError(null)
    try {
      await signUp({ email, password })
      // Persist identity details for onboarding step that creates the seller member.
      // Backend emailpass register does not accept these fields directly today,
      // so they ride through sessionStorage and land on the member via onboarding.
      sessionStorage.setItem(
        REGISTER_DRAFT_KEY,
        JSON.stringify({ first_name, last_name, email, additional_data }),
      )
      navigate("/onboarding", { state: { email, first_name, last_name } })
    } catch (error: any) {
      setServerError(error?.message || t("register.error"))
    }
  })

  return (
    <Form {...form}>
      <form onSubmit={handleSubmit} className="flex w-full flex-col gap-y-6">
        <div className="flex flex-col gap-y-4">
          <Form.Field
            control={form.control}
            name="first_name"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>{t("register.firstName")}</Form.Label>
                <Form.Control>
                  <Input autoComplete="given-name" {...field} />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <Form.Field
            control={form.control}
            name="last_name"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>{t("register.lastName")}</Form.Label>
                <Form.Control>
                  <Input autoComplete="family-name" {...field} />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <Form.Field
            control={form.control}
            name="email"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>{t("fields.email")}</Form.Label>
                <Form.Control>
                  <Input autoComplete="email" {...field} />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <Form.Field
            control={form.control}
            name="password"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>{t("fields.password")}</Form.Label>
                <Form.Control>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    {...field}
                  />
                </Form.Control>
                <Form.Hint>{t("register.passwordHint")}</Form.Hint>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <FormExtensionZone
            model="member"
            zone="register"
            control={form.control}
          />
          {serverError && (
            <Hint className="inline-flex" variant="error">
              {serverError}
            </Hint>
          )}
        </div>
        <Button className="w-full" type="submit" isLoading={isPending}>
          {t("actions.continue")}
        </Button>
      </form>
    </Form>
  )
}

const RegisterFooter = () => {
  const { t } = useTranslation()

  return (
    <div className="mt-auto md:mt-8">
      <span className="text-ui-fg-muted txt-small">
        <Trans
          t={t}
          i18nKey="register.alreadySeller"
          components={[
            <Link
              key="login-link"
              to="/login"
              className="text-ui-fg-interactive transition-fg hover:text-ui-fg-interactive-hover focus-visible:text-ui-fg-interactive-hover font-medium outline-hidden"
            />,
          ]}
        />
      </span>
    </div>
  )
}

const RegisterContent = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [nameError, setNameError] = useState<string | null>(null)

  // First/last name are collected here and carried (via the register draft +
  // navigation state) to onboarding, which lands them on the seller member.
  const validateNames = () => {
    if (!firstName.trim()) {
      setNameError(t("register.validation.firstNameRequired"))
      return false
    }
    if (!lastName.trim()) {
      setNameError(t("register.validation.lastNameRequired"))
      return false
    }
    setNameError(null)
    return true
  }

  // Phone (OTP) is the only sign-up method. The email RegisterForm is kept
  // (exported) but no longer rendered.
  return (
    <div className="mt-6">
      <RegisterHeader />
      <PhoneAuthForm
        mode="register"
        submitLabel={t("actions.continue")}
        beforeRequest={validateNames}
        extraFields={
          <div className="flex flex-col gap-y-4">
            <div className="flex flex-col gap-y-2">
              <Text size="small" weight="plus">
                {t("register.firstName")}
              </Text>
              <Input
                autoComplete="given-name"
                value={firstName}
                onChange={(e) => {
                  setFirstName(e.target.value)
                  setNameError(null)
                }}
                data-testid="register-first-name"
              />
            </div>
            <div className="flex flex-col gap-y-2">
              <Text size="small" weight="plus">
                {t("register.lastName")}
              </Text>
              <Input
                autoComplete="family-name"
                value={lastName}
                onChange={(e) => {
                  setLastName(e.target.value)
                  setNameError(null)
                }}
                data-testid="register-last-name"
              />
            </div>
            {nameError && (
              <Text size="small" className="text-ui-fg-error">
                {nameError}
              </Text>
            )}
          </div>
        }
        onVerified={(phone) => {
          sessionStorage.setItem(
            REGISTER_DRAFT_KEY,
            JSON.stringify({
              phone,
              first_name: firstName.trim(),
              last_name: lastName.trim(),
            }),
          )
          navigate("/onboarding", {
            state: {
              phone,
              first_name: firstName.trim(),
              last_name: lastName.trim(),
            },
          })
        }}
      />
      {/* DFACTORIES: legal consent + Terms / Privacy links. */}
      <AuthConsent i18nKey="register.consent" />
    </div>
  )
}

const Root = ({ children }: { children?: ReactNode }) => {
  const { feature_flags, isLoading } = useFeatureFlags()

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="text-ui-fg-interactive animate-spin" />
      </div>
    )
  }

  if (!feature_flags?.[MercurFeatureFlags.SELLER_REGISTRATION]) {
    return <Navigate to="/login" replace />
  }

  return (
    <AuthLayout>
      {Children.count(children) > 0 ? (
        children
      ) : (
        <>
          <RegisterLogo />
          <RegisterContent />
          <RegisterFooter />
        </>
      )}
    </AuthLayout>
  )
}

export const RegisterPage = Object.assign(Root, {
  Logo: RegisterLogo,
  Header: RegisterHeader,
  Form: RegisterForm,
  Footer: RegisterFooter,
})
