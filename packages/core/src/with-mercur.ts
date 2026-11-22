import "./patches/register"

import type { InputConfigWithArrayModules } from "@medusajs/framework/types"
import {
  defineConfig,
  MODULE_PACKAGE_NAMES,
  Modules,
} from '@medusajs/framework/utils'
import { assertPatchesDisabled } from "./patches"
import { disableMedusaMiddlewares } from "./utils/disable-medusa-middlewares"
import { STORE_RESTRICTED_FIELDS } from "./utils/store-restricted-fields"
import { mercurIndexSchema } from "./utils/index-schema"

type HttpConfig = NonNullable<NonNullable<InputConfigWithArrayModules["projectConfig"]>["http"]>

export type MercurInputConfig = Omit<InputConfigWithArrayModules, "projectConfig"> & {
  projectConfig?: Omit<NonNullable<InputConfigWithArrayModules["projectConfig"]>, "http"> & {
    http?: HttpConfig & {
      vendorCors?: string
    }
    mercur?: {
      /**
       * @deprecated Patches are applied when `@mercurjs/core` is imported,
       * before this config is read. Set `MERCUR_DISABLED_PATCHES` (comma
       * separated) in the process environment instead; listing a patch only
       * here fails the boot.
       */
      disabledPatches?: string[]
      /**
       * Anonymous usage telemetry (https://docs.mercurjs.com/telemetry).
       * In this fork nothing is sent unless `MERCUR_ENABLE_TELEMETRY=true` is
       * set; `false` here, `MERCUR_DISABLE_TELEMETRY=true` or `DO_NOT_TRACK=1`
       * turn it off even then.
       */
      telemetry?: boolean
    }
  }
}

export function withMercur(config: MercurInputConfig = {}): InputConfigWithArrayModules {
  assertPatchesDisabled(config.projectConfig?.mercur?.disabledPatches)
  disableMedusaMiddlewares()

  const projectConfig = {
    ...config.projectConfig,
    http: {
      ...config.projectConfig?.http,
      restrictedFields: {
        ...config.projectConfig?.http?.restrictedFields,
        store: [
          ...new Set([
            ...STORE_RESTRICTED_FIELDS,
            ...(config.projectConfig?.http?.restrictedFields?.store ?? []),
          ]),
        ],
      },
    } as any,
  }

  const admin = {
    ...config.admin,
    disable: config.admin?.disable ?? true,
  }

  const featureFlags = {
    ...config.featureFlags,
    phone_auth: config.featureFlags?.phone_auth ?? true,
    index_engine: config.featureFlags?.index_engine ?? true,
    caching: config.featureFlags?.caching ?? true,
  }

  const userModules = config.modules ?? []

  const hasModule = (resolve: string) =>
    userModules.some(
      (m) =>
        typeof m === "object" &&
        m !== null &&
        "resolve" in m &&
        m.resolve === resolve
    )

  // Auto-register the Notification module (if the consumer hasn't configured
  // their own) with the sms.ir provider on the `sms` channel alongside the
  // local provider for email/feed channels. The consumer keeps full control by
  // declaring their own `@medusajs/medusa/notification` module (e.g. to swap the
  // email provider for Resend), in which case this injection is skipped.
  const notificationModule = {
    resolve: "@medusajs/medusa/notification" as const,
    options: {
      providers: [
        {
          resolve: "@medusajs/medusa/notification-local",
          id: "local",
          options: {
            name: "Local Notification Provider",
            channels: ["email", "feed", "seller_feed", "vendor_feed"],
          },
        },
        {
          resolve: "@mercurjs/core/providers/notification-smsir",
          id: "smsir",
          options: {
            channels: ["sms"],
            apiKey: process.env.SMSIR_API_KEY,
            baseUrl: process.env.SMSIR_BASE_URL,
          },
        },
      ],
    },
  }

  const redisUrl = config.projectConfig?.redisUrl

  // The in-memory provider is per process, so multi-instance setups need Redis
  // for invalidation to reach every instance. Without clones it hands out the
  // cached objects themselves, and routes decorate rows (offers, prices).
  const cachingModule = {
    resolve: MODULE_PACKAGE_NAMES[Modules.CACHING],
    options: redisUrl
      ? {
          providers: [
            {
              resolve: "@medusajs/medusa/caching-redis",
              id: "caching-redis",
              is_default: true,
              options: { redisUrl, prefix: "mercur:" },
            },
          ],
        }
      : { in_memory: { enable: true, useClones: true } },
  }

  // Defaults go first: defineConfig keys modules by service name and the last
  // entry wins, so any registration (or `disable`) in the project overrides them.
  const modules = [
    ...(featureFlags.index_engine
      ? [
          {
            resolve: MODULE_PACKAGE_NAMES[Modules.INDEX],
            options: { schema: mercurIndexSchema },
          },
        ]
      : []),
    ...(featureFlags.caching ? [cachingModule] : []),
    ...(hasModule("@medusajs/medusa/notification") ? [] : [notificationModule]),
    ...userModules,
  ]

  const plugins = [
    ...(config.plugins ?? []),
    ...(!config.plugins?.some(
      (p) =>
        (typeof p === "string" ? p : p.resolve) === "@mercurjs/core"
    )
      ? [{ resolve: "@mercurjs/core", options: {} }]
      : []),
  ]

  // @ts-ignore
  return defineConfig({
    ...config,
    projectConfig,
    admin,
    featureFlags,
    modules,
    plugins,
  } as InputConfigWithArrayModules)
}
