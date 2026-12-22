import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

import {
  canSubmitForReview,
  imagesAfterDelete,
  isQueuedForReview,
  PENDING_PRODUCT_CHANGE_ERROR_MESSAGE,
  withPendingAttributes,
  withPendingValues,
  withPendingVariantValues,
} from "../product-change"

describe("withPendingAttributes", () => {
  const value = (name: string) => ({ id: `val_${name.toLowerCase()}`, name })
  const attribute = (name: string, values: string[], all = values) => ({
    id: `attr_${name}`,
    name,
    values: values.map(value),
    all_values: all.map(value),
  })
  const product = {
    id: "prod_1",
    attributes: [
      { ...attribute("finish", ["Matte"]), is_scoped: true },
      attribute("color", ["Red"], ["Red", "Blue"]),
      attribute("size", ["S", "M"], ["S", "M", "L"]),
      { ...attribute("cut", ["Wide", "Long"]), is_scoped: true },
      attribute("wrapped", ["false"], ["true", "false"]),
      attribute("kind", ["Cup"]),
    ],
  }
  const update = (details: Record<string, unknown>) => ({
    action: "ATTRIBUTE_UPDATE",
    details: { update: details },
  })

  it("opens the attribute drawer on the store's pending values", () => {
    // The drawer sends a value, or a select's whole selection, on every save;
    // started from live, an untouched save would take the queued one back.
    const [finish, color, size, cut, wrapped, kind] = withPendingAttributes(
      product,
      {
        status: "pending",
        actions: [
          { action: "UPDATE", details: { field: "title", value: "Requested" } },
          update({ id: "attr_finish", title: "Surface", value: "Glossy" }),
          { action: "ATTRIBUTE_REMOVE", details: { attribute_id: "attr_color" } },
          {
            action: "ATTRIBUTE_ADD",
            details: { attribute: { id: "attr_color", value_ids: ["val_blue"] } },
          },
          update({ id: "attr_size", add: ["val_l"], remove: ["val_s"] }),
          update({ id: "attr_cut", add: [{ value: "Slim" }], remove: ["val_wide"] }),
          update({ id: "attr_wrapped", value: true }),
          { action: "ATTRIBUTE_REMOVE", details: { attribute_id: "attr_kind" } },
        ],
      }
    ).attributes

    expect(finish).toMatchObject({ name: "Surface", values: [{ id: "", name: "Glossy" }] })
    expect(color.values).toEqual([value("Blue")])
    expect(size.values).toEqual([value("M"), value("L")])
    // An inline axis adds values by name: a removed one it hid could only be
    // asked back as a new value, so its changes stay as live has them.
    expect(cut.values).toEqual([value("Wide"), value("Long")])
    expect(wrapped.values).toEqual([value("true")])
    // Saving an attribute the request removes takes the removal back, which
    // the drawer can only send while it shows the attribute attached.
    expect(kind).toBe(product.attributes[5])
  })

  it("opens a select on the whole selection the request asks for", () => {
    const [, color] = withPendingAttributes(product, {
      status: "pending",
      actions: [update({ id: "attr_color", value_ids: ["val_blue"] })],
    }).attributes
    expect(color.values).toEqual([value("Blue")])
  })

  it("leaves the product as it is without a pending attribute edit", () => {
    const edit = update({ id: "attr_finish", value: "Glossy" })
    expect(withPendingAttributes(product, null)).toBe(product)
    expect(
      withPendingAttributes(product, { status: "confirmed", actions: [edit] })
    ).toBe(product)
    expect(
      withPendingAttributes(product, {
        status: "pending",
        actions: [
          { action: "UPDATE", details: { field: "title", value: "Requested" } },
          { action: "ATTRIBUTE_REMOVE", details: { attribute_id: "attr_kind" } },
        ],
      })
    ).toBe(product)
  })
})

describe("withPendingVariantValues", () => {
  const variant = {
    id: "v1",
    title: "Live",
    sku: "SKU-LIVE",
    thumbnail: "a.jpg",
    options: [{ id: "optval_1", value: "M", option: { id: "opt_1", title: "Size" } }],
    product: {
      images: [
        { id: "img_a", url: "a.jpg", variants: [{ id: "v1" }, { id: "v2" }] },
        { id: "img_b", url: "b.jpg", variants: [] },
        { id: "img_c", url: "c.jpg", variants: [{ id: "v1" }] },
      ],
    },
  }

  it("opens the variant forms on the store's pending values", () => {
    // The edit form sends every field back and the media form a delta from
    // what it shows; started from live, both would take queued edits back.
    const pending = withPendingVariantValues(variant, {
      status: "pending",
      actions: [
        { action: "UPDATE", details: { field: "title", value: "Product title" } },
        {
          action: "VARIANT_UPDATE",
          details: {
            variant_id: "v1",
            fields: {
              title: "Requested",
              thumbnail: "b.jpg",
              options: { Size: "L" },
              images: { add: ["img_b"], remove: ["img_c"] },
            },
          },
        },
        {
          action: "VARIANT_UPDATE",
          details: { variant_id: "v2", fields: { sku: "SKU-V2" } },
        },
      ],
    })

    expect(pending).toEqual({
      ...variant,
      title: "Requested",
      thumbnail: "b.jpg",
      options: [{ value: "L", option: { title: "Size" } }],
      product: {
        images: [
          { id: "img_a", url: "a.jpg", variants: [{ id: "v2" }, { id: "v1" }] },
          { id: "img_b", url: "b.jpg", variants: [{ id: "v1" }] },
          { id: "img_c", url: "c.jpg", variants: [] },
        ],
      },
    })
  })

  it("leaves the variant as it is without a pending edit of it", () => {
    const otherVariant = {
      action: "VARIANT_UPDATE",
      details: { variant_id: "v2", fields: { title: "Other" } },
    }
    const ownEdit = {
      action: "VARIANT_UPDATE",
      details: { variant_id: "v1", fields: { title: "Requested" } },
    }
    expect(withPendingVariantValues(variant, null)).toBe(variant)
    expect(
      withPendingVariantValues(variant, { status: "pending", actions: [otherVariant] })
    ).toBe(variant)
    expect(
      withPendingVariantValues(variant, { status: "confirmed", actions: [ownEdit] })
    ).toBe(variant)
  })
})

describe("withPendingValues", () => {
  const product = {
    id: "prod_1",
    title: "Live",
    subtitle: "Live sub",
    collection_id: null,
    categories: [{ id: "pcat_live", name: "Live category" }],
  }

  it("shows the field values the store's open request asks for", () => {
    // An edit form sends every field back; started from the live product, the
    // untouched ones would read to the server as the store taking them back.
    expect(
      withPendingValues(product, {
        status: "pending",
        actions: [
          { action: "UPDATE", details: { field: "title", value: "Requested" } },
          {
            action: "UPDATE",
            details: { field: "categories", value: [{ id: "pcat_new" }] },
          },
          { action: "UPDATE", details: { field: "collection_id", value: "pcol_1" } },
          { action: "VARIANT_UPDATE", details: { variant_id: "v1", fields: {} } },
        ],
      })
    ).toEqual({
      ...product,
      title: "Requested",
      categories: [{ id: "pcat_new" }],
      collection_id: "pcol_1",
    })
  })

  it("gives a queued image its live id back, and an added one none", () => {
    // The request keeps urls only, and the media form sends back the ids it
    // reads: a live image's own, never a made-up one.
    const live = {
      ...product,
      images: [
        { id: "img_a", url: "a.png" },
        { id: "img_b", url: "b.png" },
      ],
    }
    expect(
      withPendingValues(live, {
        status: "pending",
        actions: [
          {
            action: "UPDATE",
            details: {
              field: "images",
              value: [{ url: "b.png" }, { url: "new.png" }],
            },
          },
        ],
      }).images
    ).toEqual([{ id: "img_b", url: "b.png" }, { url: "new.png" }])
  })

  it("keeps no id a request holds for an image, only the live one", () => {
    // An upload's made-up id, as the media form used to send it.
    const live = { ...product, images: [{ id: "img_a", url: "a.png" }] }
    const images = withPendingValues(live, {
      status: "pending",
      actions: [
        {
          action: "UPDATE",
          details: {
            field: "images",
            value: [
              { id: "x7k2q", url: "a.png" },
              { id: "tmp_n", url: "new.png" },
            ],
          },
        },
      ],
    }).images

    expect(images).toStrictEqual([{ id: "img_a", url: "a.png" }, { url: "new.png" }])
  })

  it("leaves the product as it is without an open request", () => {
    const update = {
      action: "UPDATE",
      details: { field: "title", value: "Requested" },
    }
    expect(withPendingValues(product, null)).toBe(product)
    expect(
      withPendingValues(product, { status: "confirmed", actions: [update] })
    ).toBe(product)
  })
})

describe("isQueuedForReview", () => {
  it("is true only when the server queued the change for an operator", () => {
    expect(isQueuedForReview({ product_change: { status: "pending" } })).toBe(
      true
    )
  })

  it("is false for a change applied on the spot — an unpublished product's edit", () => {
    // Deciding this from the PRODUCT_REQUEST flag told a producer editing a
    // draft that the change awaited approval when it was already applied.
    expect(isQueuedForReview({ product_change: { status: "confirmed" } })).toBe(
      false
    )
  })

  it("is false when there is no change to read", () => {
    expect(isQueuedForReview(undefined)).toBe(false)
    expect(isQueuedForReview({ product_change: null })).toBe(false)
  })
})

describe("the pending-request refusal", () => {
  it("is the exact sentence the backend sends", () => {
    // The panel recognises the refusal by its text (the SDK keeps only the
    // message), so a wording change on one side must fail here, not in a
    // producer's toast.
    const coreStep = path.resolve(
      __dirname,
      "../../../../core/src/workflows/product-edit/steps/validate-no-pending-product-change.ts"
    )
    expect(fs.readFileSync(coreStep, "utf-8")).toContain(
      `"${PENDING_PRODUCT_CHANGE_ERROR_MESSAGE}"`
    )
  })
})

describe("canSubmitForReview", () => {
  it("offers review for a product never submitted or sent back", () => {
    expect(canSubmitForReview("draft")).toBe(true)
    expect(canSubmitForReview("rejected")).toBe(true)
  })

  it("does not offer it once the product is waiting or live", () => {
    expect(canSubmitForReview("proposed")).toBe(false)
    expect(canSubmitForReview("published")).toBe(false)
    expect(canSubmitForReview(undefined)).toBe(false)
  })
})

describe("imagesAfterDelete", () => {
  const product = { images: [{ id: "img_a", url: "a.jpg" }, { id: "img_b", url: "b.jpg" }] }

  it("keeps an image the store's open request adds when another one is deleted", () => {
    const change = {
      status: "pending",
      actions: [
        {
          action: "UPDATE",
          details: {
            field: "images",
            value: [
              { url: "a.jpg", id: "img_a" },
              { url: "b.jpg", id: "img_b" },
              { url: "c.jpg", id: "tmp_c" },
            ],
          },
        },
      ],
    }

    // A kept image sent without its id would be made again under a new one,
    // and lose its variant links.
    expect({
      withRequest: imagesAfterDelete(product, change, ["b.jpg"]),
      withoutRequest: imagesAfterDelete(product, null, ["b.jpg"]),
    }).toStrictEqual({
      withRequest: [{ id: "img_a", url: "a.jpg" }, { url: "c.jpg" }],
      withoutRequest: [{ id: "img_a", url: "a.jpg" }],
    })
  })
})
