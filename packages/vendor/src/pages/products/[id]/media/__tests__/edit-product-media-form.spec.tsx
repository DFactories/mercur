import type { ComponentProps, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

type Media = { id?: string; url: string; isThumbnail: boolean; file: File | null }

const m = vi.hoisted(() => ({
  boxes: [] as { checked: boolean; onCheckedChange: (value: boolean) => void }[],
  commands: {} as Record<string, () => void>,
  submit: undefined as undefined | (() => Promise<void>),
  added: [] as Media[],
  remove: vi.fn(),
  update: vi.fn(),
  save: vi.fn(async (_body: unknown) => undefined),
  state: [] as unknown[],
  slot: 0,
}))

// A static render keeps no state between renders; this keeps the form's, so a
// test can tick an image, render again and see which images read as ticked.
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  const useState = (initial?: unknown) => {
    const slot = m.slot++
    if (!(slot in m.state)) {
      m.state[slot] = initial
    }
    return [
      m.state[slot],
      (next: unknown) => {
        m.state[slot] = typeof next === "function" ? next(m.state[slot]) : next
      },
    ]
  }
  return { ...react, useState }
})

// The form's own state does not survive a static render: the field array's
// edits and the values a save submits are read off here instead.
vi.mock("react-hook-form", async (importOriginal) => {
  const rhf = await importOriginal<typeof import("react-hook-form")>()
  return {
    ...rhf,
    useForm: (props: Parameters<typeof rhf.useForm>[0]) => {
      const form = rhf.useForm(props)
      return {
        ...form,
        handleSubmit:
          (onValid: (values: { media: Media[] }) => Promise<void>) => () =>
            onValid({
              media: [...(form.getValues() as { media: Media[] }).media, ...m.added],
            }),
      }
    },
    useFieldArray: (props: Parameters<typeof rhf.useFieldArray>[0]) => ({
      ...rhf.useFieldArray(props),
      remove: m.remove,
      update: m.update,
    }),
  }
})
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("react-router-dom", () => ({
  Link: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock("@medusajs/ui", async (importOriginal) => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    ...(await importOriginal<typeof import("@medusajs/ui")>()),
    Tooltip: Pass,
    Checkbox: (props: { checked: boolean; onCheckedChange: (value: boolean) => void }) => {
      m.boxes.push(props)
      return null
    },
    CommandBar: Object.assign(Pass, {
      Bar: Pass,
      Value: Pass,
      Seperator: () => null,
      Command: ({ label, action }: { label: string; action: () => void }) => {
        m.commands[label] = action
        return null
      },
    }),
  }
})
vi.mock("@components/modals", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: Pass,
      Header: Pass,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: () => undefined }),
  }
})
vi.mock("@components/utilities/keybound-form", () => ({
  KeyboundForm: ({
    onSubmit,
    children,
  }: {
    onSubmit: () => Promise<void>
    children?: ReactNode
  }) => {
    m.submit = onSubmit
    return <form>{children}</form>
  },
}))
vi.mock("@hooks/api/products", () => ({
  useUpdateProduct: () => ({ mutateAsync: m.save, isPending: false }),
}))
vi.mock("@lib/client", () => ({
  sdk: {
    vendor: {
      uploads: {
        mutate: async ({ files }: { files: File[] }) => ({
          files: files.map((file) => ({ url: `https://cdn.test/${file.name}` })),
        }),
      },
    },
  },
}))
vi.mock("@components/utilities/i18n/i18n", () => ({
  i18n: { t: (key: string) => key },
}))
vi.mock("../../../common/components/upload-media-form-item", () => ({
  UploadMediaFormItem: () => null,
}))

import { withPendingValues } from "@lib/product-change"
import { EditProductMediaForm } from "../edit-product-media-form"

type Product = ComponentProps<typeof EditProductMediaForm>["product"]

// Two images the store's open request adds: the request knows them by url.
const pending = withPendingValues(
  { id: "prod_1", thumbnail: null, images: [{ id: "img_a", url: "a.png" }] },
  {
    status: "pending",
    actions: [
      {
        action: "UPDATE",
        details: {
          field: "images",
          value: [{ url: "a.png" }, { url: "new-1.png" }, { url: "new-2.png" }],
        },
      },
    ],
  }
) as unknown as Product

const render = (product: Product = pending) => {
  m.slot = 0
  m.boxes = []
  m.commands = {}
  renderToStaticMarkup(<EditProductMediaForm product={product} />)
  return m.boxes
}

beforeEach(() => {
  m.state = []
  m.added = []
  vi.clearAllMocks()
})

describe("the media form of a product with an open request", () => {
  it("ticks only the image the store ticks", () => {
    render()[1].onCheckedChange(true)

    expect(render().map(({ checked }) => checked)).toEqual([false, true, false])
  })

  it("deletes and promotes the image the store ticks, by its url", () => {
    render()[1].onCheckedChange(true)
    render()
    m.commands["actions.delete"]()

    render()[2].onCheckedChange(true)
    render()
    m.commands["products.media.makeThumbnail"]()

    expect(m.remove).toHaveBeenCalledWith([1])
    expect(m.update).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ url: "new-2.png", isThumbnail: true })
    )
  })
})

describe("the media form's save", () => {
  it("sends a live image with its id, and no made-up id with any other", async () => {
    // The thumbnail is none of the images, and the upload control gives a new
    // file a made-up id: either would become an image's id.
    render({
      id: "prod_1",
      thumbnail: "cover.png",
      images: [{ id: "img_a", url: "a.png" }],
    } as unknown as Product)
    m.added = [
      {
        id: "tmp_n",
        url: "blob:new",
        isThumbnail: false,
        file: new File(["x"], "new.png"),
      },
    ]

    await m.submit!()

    expect(m.save.mock.calls[0][0]).toEqual({
      images: [
        { url: "cover.png" },
        { id: "img_a", url: "a.png" },
        { url: "https://cdn.test/new.png" },
      ],
      thumbnail: "cover.png",
    })
  })
})
