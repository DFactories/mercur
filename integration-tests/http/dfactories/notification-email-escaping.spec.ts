import {
  CreateNotificationDTO,
  INotificationModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { registerNotificationEvent } from "@mercurjs/core/notification/catalog"
import { inviteSellerWorkflow } from "@mercurjs/core/workflows"
import { sendNotificationWorkflow } from "@mercurjs/core/workflows/notification/send-notification"
import { MercurModules } from "@mercurjs/types"

import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(120000)

/**
 * REGRESSION (SUP-1) — what someone typed reaches an email as text.
 *
 * The host's contact form (POST /store/contact, no login) files a ticket and
 * mails its receipt through this pipeline to whatever address the visitor
 * typed. The basic email builder wrote every key, every value and the subject
 * into the HTML as they came, so a name or a subject carrying markup arrived
 * as a live link in mail sent from the marketplace's own address. A store
 * name is no different: the producer writes it, the platform mails it.
 *
 * The body now escapes all three, and an event that declares its variables
 * shows those only: a payload also carries ids and, on a guest event,
 * whatever the form sent.
 */

const SCRIPT = `<script>alert("x")</script>`
const STORE_NAME = `Acme <a href="https://evil.example/login">verify your account</a> & Co`
const SUBJECT = `Re: <b>your store</b> & "more"`
// An event a host registers without declaring its variables.
const UNDECLARED_EVENT = "dfactories.test.undeclared-variables"

type NotificationSettings = {
  upsertChannelConfigs: (
    updates: {
      event_key: string
      channel: string
      enabled: boolean
      subject?: string
    }[]
  ) => Promise<void>
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    describe("Notifications - the email body escapes what it renders", () => {
      let container: MedusaContainer
      let sellerId: string
      let created: jest.SpyInstance

      beforeAll(async () => {
        container = getContainer()

        registerNotificationEvent({
          key: UNDECLARED_EVENT,
          audience: "customer",
          label: "Undeclared",
          availableChannels: ["email"],
          resolve: async () => [{ email: "visitor@example.com", phone: null }],
        })

        const { seller } = await createSellerUser(container, {
          email: "escape-seller@test.com",
          name: STORE_NAME,
        })
        sellerId = (seller as { id: string }).id

        await container
          .resolve<NotificationSettings>(MercurModules.NOTIFICATION_SETTINGS)
          .upsertChannelConfigs([
            {
              event_key: "seller.approved",
              channel: "email",
              enabled: true,
              subject: SUBJECT,
            },
            { event_key: UNDECLARED_EVENT, channel: "email", enabled: true },
          ])
      })

      beforeEach(() => {
        // `content` is not stored on the notification row, so the message is
        // read where the pipeline hands it to the notification module.
        created = jest.spyOn(
          container.resolve<INotificationModuleService>(Modules.NOTIFICATION),
          "createNotifications"
        )
      })

      afterEach(() => created.mockRestore())

      const emailsSent = (): CreateNotificationDTO[] =>
        created.mock.calls
          .flatMap(([input]) => (Array.isArray(input) ? input : [input]))
          .filter((n: CreateNotificationDTO) => n.channel === "email")

      const run = (event_key: string, payload: Record<string, unknown>) =>
        sendNotificationWorkflow(container).run({
          input: {
            event_key,
            payload,
            occurred_at: new Date().toISOString(),
            dedupe_key: `${event_key}:${payload.id ?? "none"}`,
          },
        })

      it("writes a store name and an operator's subject into the HTML as text", async () => {
        await run("seller.approved", { id: sellerId })

        const emails = emailsSent()
        expect(emails).toHaveLength(1)
        const { subject, html } = emails[0].content!

        expect(html).not.toContain("<a href")
        expect(html).not.toContain("<b>")
        expect(html).toContain(
          "Acme &lt;a href=&quot;https://evil.example/login&quot;&gt;verify your account&lt;/a&gt; &amp; Co"
        )
        expect(html).toContain(
          "Re: &lt;b&gt;your store&lt;/b&gt; &amp; &quot;more&quot;"
        )
        // The Subject header is plain text, not HTML: escaping it there would
        // show the reader `&amp;`.
        expect(subject).toEqual(SUBJECT)
      })

      it("shows only the variables the event declares", async () => {
        await run("seller.approved", { id: sellerId, note: SCRIPT })

        const emails = emailsSent()
        expect(emails).toHaveLength(1)
        const { html } = emails[0].content!

        expect(html).toContain("seller_name")
        expect(html).not.toContain("alert")
        expect(html).not.toContain(sellerId)
      })

      it("escapes the keys as well when an event declares no variables", async () => {
        const { result } = await run(UNDECLARED_EVENT, {
          "<b>key</b>": SCRIPT,
          reference: "SUP-100042",
        })

        // The event registered above reached the pipeline.
        expect(result).toEqual({ sent: 1 })
        const { html } = emailsSent()[0].content!

        expect(html).not.toContain("<b>")
        expect(html).not.toContain("<script")
        expect(html).toContain("&lt;b&gt;key&lt;/b&gt;")
        expect(html).toContain(
          "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"
        )
        expect(html).toContain("SUP-100042")
      })

      it("escapes the address and the link of a seller invitation", async () => {
        await inviteSellerWorkflow(container).run({
          input: {
            email: `"><img src=x>@example.com`,
            registration_url: `https://example.com/register?token=a&next="><script>alert(1)</script>`,
          },
        })

        const emails = emailsSent()
        expect(emails).toHaveLength(1)
        const { html } = emails[0].content!

        expect(html).not.toContain("<img")
        expect(html).not.toContain("<script")
        expect(html).toContain("&quot;&gt;&lt;img src=x&gt;@example.com")
        expect(html).toContain(
          `href="https://example.com/register?token=a&amp;next=&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"`
        )
      })
    })
  },
})
