import path from 'path'

import { loadEnv } from '@medusajs/framework/utils'
import { withMercur } from '@mercurjs/core'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

module.exports = withMercur({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      vendorCors: process.env.VENDOR_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET || "supersecret",
      cookieSecret: process.env.COOKIE_SECRET || "supersecret",
    }
  },
  featureFlags: {
    seller_registration: true,
  },
  plugins: [
    {
      resolve: '@mercurjs/magento2-connector-plugin',
      options: { allowed_webhook_hosts: ['127.0.0.1'] },
    },
  ],
  modules: [
    {
      resolve: '@medusajs/medusa/payment',
      options: {
        providers: [
          {
            resolve: '@mercurjs/magento2-connector-plugin/providers/payment-external',
            id: 'external',
          },
        ],
      },
    },
    {
      resolve: '@mercurjs/core/modules/admin-ui',
      options: {
        appDir: '',
        path: '/dashboard',
        disable: true
      }
    },
    {
      resolve: '@mercurjs/core/modules/vendor-ui',
      options: {
        appDir: '',
        path: '/seller',
        disable: true
      }
    },
    // As the requests block asks a project to configure it (its docs in
    // packages/registry): http/custom-fields reads the table this creates.
    {
      resolve: '@mercurjs/core/modules/custom-fields',
      options: {
        customFields: {
          ProductCollection: {
            request_status: {
              type: 'enum',
              enum: ['draft', 'pending', 'accepted', 'rejected'],
              defaultValue: 'draft',
            },
          },
        },
      },
    },
    // Meilisearch block — registered only when the env vars are present, i.e. the
    // dedicated `test:integration:meilisearch` script. The block ships in
    // @mercurjs/registry rather than @mercurjs/core, so the default HTTP run has
    // no meilisearch module and jest.config.js skips those specs.
    ...(process.env.MEILISEARCH_HOST
      ? [
          {
            resolve: path.join(
              __dirname,
              '../packages/registry/src/meilisearch/modules/meilisearch'
            ),
            options: {
              host: process.env.MEILISEARCH_HOST,
              apiKey: process.env.MEILISEARCH_API_KEY,
            },
          },
        ]
      : []),
  ],
})
