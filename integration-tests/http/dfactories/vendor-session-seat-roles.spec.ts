import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SellerRole } from "@mercurjs/types"
import jwt from "jsonwebtoken"

import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(120000)

/**
 * R2-36: a seller role belongs to one seat of one store.
 *
 * - On a panel session `req.auth_context` IS `req.session.auth_context`, and
 *   the seat check wrote the role onto it only when the seat had one. The next
 *   request started from the previous store's role, so a role-less seat passed
 *   every route policy.
 * - The store list skipped the seat check by a case-sensitive pattern, but
 *   Express routes `/VENDOR/SELLERS` to it too; and the list's bank details
 *   were judged by whichever role the request carried.
 * - `/vendor/members/me` and the team list reach other stores' bank details
 *   through `member.sellers`, every store a member sits on, judged by the
 *   selected store's role.
 *
 * A row that may never show a bank account asserts only that the account is
 * absent, never the status: a field guard may refuse the path with a 400.
 */
const IBAN = {
  A: "IR110540102680020817909011",
  B: "IR220540102680020817909022",
  C: "IR330540102680020817909033",
}

const ME_SELLER_FIELDS =
  "+seller.*,+seller.address.*,+seller.payment_details.*,+seller.professional_details.*"
const SELLER_DETAIL_FIELDS =
  "+address.*,+payment_details.*,+professional_details.*"

type Headers = Record<string, string>
type Res = { status: number; data: Record<string, unknown> }
type Store = { sellerId: string; ownerId: string }

type SellerModule = {
  createPaymentDetails: (data: Record<string, unknown>) => Promise<unknown>
  createSellerMembers: (data: Record<string, unknown>) => Promise<unknown>
  createMemberInvites: (data: Record<string, unknown>) => Promise<unknown>
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - a seller role belongs to one seat", () => {
      let container: MedusaContainer
      let a: Store
      let b: Store
      let c: Store

      const call = async (
        method: "get" | "post",
        url: string,
        headers: Headers = {},
        body: Record<string, unknown> = {}
      ): Promise<Res> => {
        try {
          const res =
            method === "get"
              ? await api.get(url, { headers })
              : await api.post(url, body, { headers })
          return { status: res.status, data: res.data }
        } catch (e: unknown) {
          const err = e as { response?: Res }
          if (!err.response?.status) throw e
          return { status: err.response.status, data: err.response.data }
        }
      }

      const leaked = (res: Res, ...ibans: string[]) =>
        ibans.filter((iban) => JSON.stringify(res.data ?? null).includes(iban))

      const tokenFor = (memberId: string, roles?: string[]) => {
        const config = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
        const { jwtSecret, jwtOptions } = config.projectConfig.http
        return jwt.sign(
          {
            actor_id: memberId,
            actor_type: "member",
            auth_identity_id: `test_ai_${memberId}`,
            ...(roles ? { app_metadata: { roles } } : {}),
          },
          jwtSecret as string,
          { expiresIn: "1d", ...(jwtOptions ?? {}) }
        )
      }

      const bearer = (memberId: string, sellerId?: string): Headers => ({
        authorization: `Bearer ${tokenFor(memberId)}`,
        ...(sellerId ? { "x-seller-id": sellerId } : {}),
      })

      /** A panel sign-in: from here on only the cookie is sent. */
      const signIn = async (token: string): Promise<Headers> => {
        const res = await api.post(
          "/auth/session",
          {},
          { headers: { authorization: `Bearer ${token}` } }
        )
        const cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0]
        expect(cookie).toMatch(/^connect\.sid=/)
        return { cookie }
      }

      const select = async (session: Headers, sellerId: string) =>
        expect(
          (await call("post", "/vendor/sellers/select", session, { seller_id: sellerId }))
            .status
        ).toBe(200)

      beforeEach(async () => {
        container = getContainer()
        const sellerModule = container.resolve<SellerModule>("seller")

        const store = async (key: keyof typeof IBAN): Promise<Store> => {
          const created = await createSellerUser(container, {
            email: `owner-${key.toLowerCase()}@test.com`,
            name: `Store ${key}`,
          })
          const sellerId = (created.seller as { id: string }).id
          await sellerModule.createPaymentDetails({
            seller_id: sellerId,
            holder_name: `Store ${key}`,
            iban: IBAN[key],
            account_number: "0201234567001",
          })
          return { sellerId, ownerId: created.member.id }
        }
        const seat = (store: Store, member: Store, role_id: string | null) =>
          sellerModule.createSellerMembers({
            seller_id: store.sellerId,
            member_id: member.ownerId,
            role_id,
            is_owner: false,
          })

        a = await store("A")
        b = await store("B")
        c = await store("C")

        // A's owner holds a seat on B with no role.
        await seat(b, a, null)
        // C's owner is Support on B and Inventory on A.
        await seat(b, c, SellerRole.SUPPORT)
        await seat(a, c, SellerRole.INVENTORY_MANAGEMENT)
        // B's owner keeps A's books.
        await seat(a, b, SellerRole.ACCOUNTING)
      })

      it("refuses a role-less seat after a request on the member's own store", async () => {
        const session = await signIn(tokenFor(a.ownerId))
        await select(session, a.sellerId)
        expect((await call("get", "/vendor/sellers/me", session)).status).toBe(200)
        await select(session, b.sellerId)

        const detail = await call("get", `/vendor/sellers/${b.sellerId}`, session)
        // A seat with no role holds no permission at all.
        expect([detail.status, detail.data.message]).toEqual([
          403,
          "Missing required permission: store:view",
        ])

        const me = await call(
          "get",
          "/vendor/sellers/me?fields=id,payment_details.iban",
          session
        )
        expect(leaked(me, IBAN.B)).toEqual([])
      })

      it("shows Support no bank details in the store list after a request on its own store", async () => {
        const session = await signIn(tokenFor(c.ownerId))
        await select(session, c.sellerId)
        expect((await call("get", "/vendor/sellers/me", session)).status).toBe(200)

        const list = await call(
          "get",
          "/vendor/sellers?fields=seller.id,seller.payment_details.iban",
          session
        )
        expect(leaked(list, IBAN.A, IBAN.B, IBAN.C)).toEqual([])
      })

      it("answers the store list on every spelling before a store is selected", async () => {
        const session = await signIn(tokenFor(a.ownerId))
        const anyBearer = bearer(a.ownerId)
        const stores = [a.sellerId, b.sellerId].sort()

        const answers: string[] = []
        for (const path of [
          "/vendor/sellers",
          "/VENDOR/SELLERS",
          "/vendor/sellers/",
          "/Vendor/Sellers/",
        ]) {
          for (const [how, headers] of [
            ["session", session],
            ["bearer", anyBearer],
          ] as const) {
            const res = await call("get", path, headers)
            const rows = (res.data.seller_members ?? []) as { seller: { id: string } }[]
            const ids = rows.map((row) => row.seller.id).sort()
            answers.push(
              `${how} ${path} ${res.status} ${
                JSON.stringify(ids) === JSON.stringify(stores) ? "both stores" : res.data.message
              }`
            )
          }
        }
        // The seat check's own sign-in is skipped on these spellings now; each
        // route still signs the caller in itself.
        for (const [method, path] of [
          ["get", "/VENDOR/FEATURE-FLAGS"],
          ["get", "/VENDOR/SELLERS"],
          ["get", "/VENDOR/STORES"],
          ["post", "/VENDOR/SELLERS/SELECT"],
          ["post", "/VENDOR/MEMBERS/INVITES/ACCEPT"],
        ] as const) {
          answers.push(`anonymous ${path} ${(await call(method, path)).status}`)
        }

        expect(answers).toEqual([
          "session /vendor/sellers 200 both stores",
          "bearer /vendor/sellers 200 both stores",
          "session /VENDOR/SELLERS 200 both stores",
          "bearer /VENDOR/SELLERS 200 both stores",
          "session /vendor/sellers/ 200 both stores",
          "bearer /vendor/sellers/ 200 both stores",
          "session /Vendor/Sellers/ 200 both stores",
          "bearer /Vendor/Sellers/ 200 both stores",
          "anonymous /VENDOR/FEATURE-FLAGS 200",
          "anonymous /VENDOR/SELLERS 401",
          "anonymous /VENDOR/STORES 401",
          "anonymous /VENDOR/SELLERS/SELECT 401",
          "anonymous /VENDOR/MEMBERS/INVITES/ACCEPT 401",
        ])
      })

      it("judges no other store's bank details in the store list by the selected store's role, on any spelling", async () => {
        // Both own the store they select; A's owner holds a seat with no role
        // on B, C's owner is Support on B.
        const found: [string, string[]][] = []
        for (const [who, own] of [
          ["A's owner", a],
          ["C's owner", c],
        ] as const) {
          const session = await signIn(tokenFor(own.ownerId))
          await select(session, own.sellerId)
          for (const path of ["/VENDOR/SELLERS", "/Vendor/Sellers/"]) {
            const list = await call(
              "get",
              `${path}?fields=seller.id,seller.payment_details.iban`,
              session
            )
            found.push([`${who} ${path}`, leaked(list, IBAN.B)])
          }
        }
        expect(found).toEqual([
          ["A's owner /VENDOR/SELLERS", []],
          ["A's owner /Vendor/Sellers/", []],
          ["C's owner /VENDOR/SELLERS", []],
          ["C's owner /Vendor/Sellers/", []],
        ])
      })

      it("judges no store list by a role a session saved before this fix, and lends that role to no seat", async () => {
        // Core .45 and older saved the seat role into the session; a token
        // carrying it signs in to exactly that session.
        const stale = await signIn(
          tokenFor(a.ownerId, [SellerRole.SELLER_ADMINISTRATION])
        )

        await select(stale, b.sellerId)
        const detail = await call("get", `/vendor/sellers/${b.sellerId}`, stale)
        // A seat with no role holds no permission at all.
        expect([detail.status, detail.data.message]).toEqual([
          403,
          "Missing required permission: store:view",
        ])

        const lists: [string, string[]][] = []
        for (const path of ["/vendor/sellers", "/VENDOR/SELLERS", "/vendor/sellers/"]) {
          const list = await call(
            "get",
            `${path}?fields=seller.id,seller.payment_details.iban`,
            stale
          )
          lists.push([path, leaked(list, IBAN.A, IBAN.B)])
        }
        expect(lists).toEqual([
          ["/vendor/sellers", []],
          ["/VENDOR/SELLERS", []],
          ["/vendor/sellers/", []],
        ])
      })

      it("never judges another store's bank details by the selected store's role", async () => {
        const owner = bearer(a.ownerId, a.sellerId)
        const urls = [
          "/vendor/members/me?fields=id,member.sellers.id,member.sellers.payment_details.iban",
          "/vendor/members/me?fields=id,*member.sellers.payment_details",
          `/vendor/sellers/${a.sellerId}/members?fields=id,member.sellers.id,member.sellers.payment_details.iban`,
          `/vendor/sellers/${a.sellerId}/members/me?fields=id,member.sellers.payment_details.iban`,
        ]

        const found: [string, string[]][] = []
        for (const url of urls) {
          found.push([url, leaked(await call("get", url, owner), IBAN.B, IBAN.C)])
        }

        const update = "/vendor/members/me?fields=id,member.sellers.payment_details.iban"
        found.push([
          `POST ${update}`,
          leaked(await call("post", update, owner, { first_name: "Owner A" }), IBAN.B, IBAN.C),
        ])

        const session = await signIn(tokenFor(a.ownerId))
        await select(session, a.sellerId)
        for (const url of [
          "/VENDOR/MEMBERS/ME?fields=id,member.sellers.payment_details.iban",
          "/vendor/members/me/?fields=id,member.sellers.payment_details.iban",
        ]) {
          found.push([`session ${url}`, leaked(await call("get", url, session), IBAN.B, IBAN.C)])
        }

        expect(found).toEqual([
          ...urls.map((url) => [url, []]),
          [`POST ${update}`, []],
          ["session /VENDOR/MEMBERS/ME?fields=id,member.sellers.payment_details.iban", []],
          ["session /vendor/members/me/?fields=id,member.sellers.payment_details.iban", []],
        ])
      })

      it("still shows a store's own bank details to the roles that may read them, as the store page asks", async () => {
        const meQuery = `/vendor/members/me?fields=${encodeURIComponent(ME_SELLER_FIELDS)}`
        const detailQuery = `/vendor/sellers/${a.sellerId}?fields=${encodeURIComponent(
          SELLER_DETAIL_FIELDS
        )}`

        const owner = bearer(a.ownerId, a.sellerId)

        // /members/me answers both: the owner and Accounting may read the
        // store's bank details.
        for (const [who, headers] of [
          ["owner", owner],
          ["accounting", bearer(b.ownerId, a.sellerId)],
        ] as const) {
          const me = await call("get", meQuery, headers)
          const seat = me.data.seller_member as
            | { seller?: { payment_details?: { iban?: string } } }
            | undefined
          expect([who, me.status, me.data.message, seat?.seller?.payment_details?.iban]).toEqual(
            [who, 200, undefined, IBAN.A]
          )
        }

        const detail = await call("get", detailQuery, owner)
        const own = detail.data.seller as { payment_details?: { iban?: string } } | undefined
        expect([detail.status, detail.data.message, own?.payment_details?.iban]).toEqual([
          200,
          undefined,
          IBAN.A,
        ])

        const support = await call("get", meQuery, bearer(c.ownerId, b.sellerId))
        expect(support.status).toBe(200)
        expect(leaked(support, IBAN.B)).toEqual([])
      })

      it("still carries each seat's own role through a route policy on a panel session", async () => {
        // The panels sign in by cookie only; a role lost there would refuse
        // every policy route in them.
        const detail = (sellerId: string) =>
          `/vendor/sellers/${sellerId}?fields=${encodeURIComponent(SELLER_DETAIL_FIELDS)}`
        const ibanIn = (res: Res) =>
          (res.data.seller as { payment_details?: { iban?: string } } | undefined)
            ?.payment_details?.iban

        const owner = await signIn(tokenFor(a.ownerId))
        await select(owner, a.sellerId)
        const ownerRead = await call("get", detail(a.sellerId), owner)

        // B's owner keeps A's books: Accounting may change A's bank account but
        // not the store itself, and the refusal names the permission it lacks.
        // On their own store they hold every permission.
        const accounting = await signIn(tokenFor(b.ownerId))
        await select(accounting, a.sellerId)
        const accountingWrite = await call(
          "post",
          `/vendor/sellers/${a.sellerId}/payment-details`,
          accounting,
          { holder_name: "Store A", iban: IBAN.A }
        )
        const accountingEdit = await call(
          "post",
          `/vendor/sellers/${a.sellerId}`,
          accounting,
          { name: "Renamed by the books" }
        )
        await select(accounting, b.sellerId)
        const ownStoreRead = await call("get", detail(b.sellerId), accounting)

        expect([
          [ownerRead.status, ibanIn(ownerRead)],
          [accountingWrite.status],
          [accountingEdit.status, accountingEdit.data.message],
          [ownStoreRead.status, ibanIn(ownStoreRead)],
        ]).toEqual([
          [200, IBAN.A],
          [200],
          [403, "Missing required permission: store:edit"],
          [200, IBAN.B],
        ])
      })

      it("shows a seat with a role its own store's team and open invites, never an invite token and never another store's team", async () => {
        // The role map gives every built-in role `members: view`. This holds
        // where that reading ends.
        const sellerModule = container.resolve<SellerModule>("seller")
        const seat = (store: Store, member: Store, role_id: string) =>
          sellerModule.createSellerMembers({
            seller_id: store.sellerId,
            member_id: member.ownerId,
            role_id,
            is_owner: false,
          })
        await seat(c, a, SellerRole.ORDER_MANAGEMENT)
        await seat(c, b, SellerRole.ASSISTED_OPERATOR)
        for (const [key, store] of Object.entries({ a, b, c })) {
          await sellerModule.createMemberInvites({
            seller_id: store.sellerId,
            email: `invited-${key}@test.com`,
            role_id: SellerRole.SUPPORT,
          })
        }
        const { data: stored } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({
            entity: "member_invite",
            fields: ["id", "seller_id", "token_hash"],
          })
        expect(stored.map((invite) => invite.token_hash).filter(Boolean)).toHaveLength(3)

        const team = (sellerId: string) => `/vendor/sellers/${sellerId}/members`
        const seats: [string, Store, Store][] = [
          [SellerRole.SELLER_ADMINISTRATION, a, a],
          [SellerRole.SUPPORT, c, b],
          [SellerRole.INVENTORY_MANAGEMENT, c, a],
          [SellerRole.ACCOUNTING, b, a],
          [SellerRole.ORDER_MANAGEMENT, a, c],
          [SellerRole.ASSISTED_OPERATOR, b, c],
        ]

        for (const [role, member, store] of seats) {
          const headers = bearer(member.ownerId, store.sellerId)
          const members = await call("get", team(store.sellerId), headers)
          const invites = await call("get", `${team(store.sellerId)}/invites`, headers)
          const token = await call("get", `${team(store.sellerId)}/invites?fields=id,token`, headers)
          const hash = await call("get", `${team(store.sellerId)}/invites?fields=id,token_hash`, headers)
          const elsewhere = [a, b, c].find(
            (other) => other !== store && other !== member
          ) as Store
          const otherStore = await call("get", team(elsewhere.sellerId), headers)

          expect([
            role,
            members.status,
            invites.status,
            token.status,
            hash.status,
            otherStore.status,
          ]).toEqual([role, 200, 200, 400, 400, 404])

          const own = stored.filter((invite) => invite.seller_id === store.sellerId)
          const rows = invites.data.member_invites as Record<string, unknown>[]
          expect(rows.map((row) => row.id)).toEqual(own.map((invite) => invite.id))
          const body = JSON.stringify(invites.data)
          expect(body).not.toContain("token")
          expect(body).not.toContain(own[0].token_hash)
        }

        // A's owner sits on B with no role.
        const roleless = await call("get", team(b.sellerId), bearer(a.ownerId, b.sellerId))
        expect([roleless.status, roleless.data.message]).toEqual([
          403,
          "Missing required permission: members:view",
        ])
      })

      it("sorts no store list or team list by bank details, so no pivot spells out another store's account", async () => {
        // A's owner holds no role on B but may write A's own account. Review r1
        // rebuilt B's IBAN by writing guesses as A's and reading which store
        // the list put first.
        const owner = bearer(a.ownerId, a.sellerId)
        const session = await signIn(tokenFor(a.ownerId))
        await select(session, a.sellerId)

        const label: Record<string, string> = {
          [a.sellerId]: "A",
          [b.sellerId]: "B",
          [a.ownerId]: "a",
          [b.ownerId]: "b",
          [c.ownerId]: "c",
        }
        const lists = [
          ...["/vendor/sellers", "/VENDOR/SELLERS", "/vendor/sellers/"].map((path) => ({
            path,
            query: "fields=id,seller_id&order=%sseller.payment_details.iban",
            rows: /^(AB|BA)$/,
          })),
          ...[
            `/vendor/sellers/${a.sellerId}/members`,
            `/VENDOR/SELLERS/${a.sellerId}/MEMBERS`,
            `/vendor/sellers/${a.sellerId}/members/`,
          ].map((path) => ({
            path,
            query: "fields=id,member_id&order=%smember.sellers.payment_details.iban",
            rows: /^(?=.*a)(?=.*b)(?=.*c)[abc]{3}$/,
          })),
        ]

        // Each list as its reader sees it: the rows in order, or the status.
        const seen = new Map<string, Set<string>>()
        for (const pivot of [IBAN.B.slice(0, -1) + "1", IBAN.B.slice(0, -1) + "3"]) {
          const write = await call(
            "post",
            `/vendor/sellers/${a.sellerId}/payment-details`,
            owner,
            { holder_name: "Store A", iban: pivot }
          )
          expect(write.status).toBe(200)

          for (const [how, headers] of [
            ["bearer", owner],
            ["session", session],
          ] as const) {
            for (const { path, query } of lists) {
              for (const direction of ["", "-"]) {
                const res = await call(
                  "get",
                  `${path}?${query.replace("%s", direction)}`,
                  headers
                )
                const rows = (res.data.seller_members ?? []) as {
                  seller_id?: string
                  member_id?: string
                }[]
                const answer =
                  res.status === 200
                    ? rows.map((row) => label[row.seller_id ?? row.member_id ?? ""]).join("")
                    : String(res.status)
                const key = `${how} ${path}`
                seen.set(key, (seen.get(key) ?? new Set()).add(answer))
              }
            }
          }
        }

        // Whichever the pivot and the direction, a list reads the same: a sort
        // that told B's account from A's would differ. A refusal (400) or the
        // list unsorted both pass; a sign-in or store error does not.
        expect(
          [...seen].map(([key, answers]) => [key, [...answers]])
        ).toEqual(
          ["bearer", "session"].flatMap((how) =>
            lists.map(({ path, rows }) => [
              `${how} ${path}`,
              [expect.stringMatching(new RegExp(`^400$|${rows.source}`))],
            ])
          )
        )
      })
    })
  },
})
