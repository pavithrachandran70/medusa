import {
  COMPARE_PRODUCT_FIELDS,
  fetchCompareProducts,
  PLACEHOLDER_IMAGE,
  StoreProductRaw,
  StoreVariantRaw,
} from "../fetch-compare-products"

const variant = (
  overrides: Partial<StoreVariantRaw> = {}
): StoreVariantRaw => ({
  id: "var_1",
  title: "Medium",
  options: [{ value: "M", option: { title: "Size" } }],
  calculated_price: { calculated_amount: 10, currency_code: "usd" },
  inventory_quantity: 5,
  manage_inventory: true,
  allow_backorder: false,
  ...overrides,
})

const product = (
  id: string,
  overrides: Partial<StoreProductRaw> = {}
): StoreProductRaw => ({
  id,
  title: `Title ${id}`,
  handle: id,
  thumbnail: "https://img.test/thumb.png",
  images: [{ url: "https://img.test/first.png" }],
  variants: [variant({ id: `${id}_v1` })],
  ...overrides,
})

const setup = (products: StoreProductRaw[]) => {
  const client = { list: jest.fn().mockResolvedValue({ products }) }
  const options = {
    regionId: "reg_1",
    client,
    publishableKey: "pk_test",
  }
  return { client, options }
}

describe("fetchCompareProducts", () => {
  it("requests GET /store/products with the id filter, region, publishable key and fields", async () => {
    const { client, options } = setup([product("p1"), product("p2")])

    await fetchCompareProducts(["p1", "p2"], options)

    expect(client.list).toHaveBeenCalledTimes(1)
    const [query, headers] = client.list.mock.calls[0]
    expect(query.id).toEqual(["p1", "p2"])
    expect(query.region_id).toBe("reg_1")
    expect(String(query.fields).split(",")).toEqual([
      "id",
      "title",
      "handle",
      "thumbnail",
      "images.url",
      "variants.id",
      "variants.title",
      "variants.options.value",
      "variants.options.option.title",
      "variants.calculated_price",
      "variants.inventory_quantity",
      "variants.manage_inventory",
      "variants.allow_backorder",
    ])
    expect(String(query.fields)).toBe(COMPARE_PRODUCT_FIELDS.join(","))
    expect(headers).toEqual({ "x-publishable-api-key": "pk_test" })
  })

  it("uses the thumbnail, else the first image, else the placeholder", async () => {
    const { options } = setup([
      product("p1"),
      product("p2", { thumbnail: null }),
      product("p3", { thumbnail: "", images: [] }),
    ])

    const { products } = await fetchCompareProducts(["p1", "p2", "p3"], options)

    expect(products[0].image).toBe("https://img.test/thumb.png")
    expect(products[1].image).toBe("https://img.test/first.png")
    expect(products[2].image).toBe(PLACEHOLDER_IMAGE)
  })

  it("prices at the lowest amount, flags from when prices differ, and returns null with no price", async () => {
    const { options } = setup([
      product("p1", {
        variants: [
          variant({
            id: "a",
            calculated_price: { calculated_amount: 25, currency_code: "usd" },
          }),
          variant({
            id: "b",
            calculated_price: { calculated_amount: 10, currency_code: "usd" },
          }),
        ],
      }),
      product("p2", {
        variants: [variant({ id: "c" }), variant({ id: "d" })],
      }),
      product("p3", {
        variants: [variant({ id: "e", calculated_price: null })],
      }),
    ])

    const { products } = await fetchCompareProducts(["p1", "p2", "p3"], options)

    expect(products[0].price).toEqual({
      amount: 10,
      currencyCode: "usd",
      from: true,
    })
    expect(products[1].price).toEqual({
      amount: 10,
      currencyCode: "usd",
      from: false,
    })
    expect(products[2].price).toBeNull()
  })

  it("maps each variant to a title with its option values", async () => {
    const { options } = setup([
      product("p1", {
        variants: [
          variant({
            id: "v_a",
            title: "Large / Red",
            options: [
              { value: "L", option: { title: "Size" } },
              { value: "Red", option: { title: "Color" } },
            ],
          }),
        ],
      }),
    ])

    const { products } = await fetchCompareProducts(["p1"], options)

    expect(products[0].variants).toEqual([
      {
        id: "v_a",
        title: "Large / Red",
        options: [
          { title: "Size", value: "L" },
          { title: "Color", value: "Red" },
        ],
      },
    ])
  })

  it("treats a variant with manage_inventory false as available", async () => {
    const { options } = setup([
      product("p1", {
        variants: [variant({ manage_inventory: false, inventory_quantity: 0 })],
      }),
    ])

    const { products } = await fetchCompareProducts(["p1"], options)

    expect(products[0].available).toBe(true)
  })

  it("treats a variant with allow_backorder true as available", async () => {
    const { options } = setup([
      product("p1", {
        variants: [
          variant({
            manage_inventory: true,
            allow_backorder: true,
            inventory_quantity: 0,
          }),
        ],
      }),
    ])

    const { products } = await fetchCompareProducts(["p1"], options)

    expect(products[0].available).toBe(true)
  })

  it("is available when inventory_quantity > 0 and unavailable when all variants are at 0", async () => {
    const { options } = setup([
      product("p1", {
        variants: [
          variant({ id: "a", inventory_quantity: 0 }),
          variant({ id: "b", inventory_quantity: 3 }),
        ],
      }),
      product("p2", {
        variants: [
          variant({ id: "c", inventory_quantity: 0 }),
          variant({ id: "d", inventory_quantity: 0 }),
        ],
      }),
    ])

    const { products } = await fetchCompareProducts(["p1", "p2"], options)

    expect(products[0].available).toBe(true)
    expect(products[1].available).toBe(false)
    expect(products[1].variants).toHaveLength(2)
  })

  it("returns a product with no variants as unavailable with an empty variants list", async () => {
    const { options } = setup([
      product("p1", { variants: [] }),
      product("p2", { variants: null }),
    ])

    const { products, missingIds } = await fetchCompareProducts(
      ["p1", "p2"],
      options
    )

    expect(missingIds).toEqual([])
    expect(products).toHaveLength(2)
    products.forEach((p) => {
      expect(p.variants).toEqual([])
      expect(p.available).toBe(false)
      expect(p.price).toBeNull()
    })
  })

  it("counts manage_inventory true with a missing inventory_quantity as unavailable", async () => {
    const { options } = setup([
      product("p1", {
        variants: [
          variant({ manage_inventory: true, inventory_quantity: undefined }),
        ],
      }),
    ])

    const { products } = await fetchCompareProducts(["p1"], options)

    expect(products).toHaveLength(1)
    expect(products[0].available).toBe(false)
  })

  it("returns products in the order of ids, not the response order", async () => {
    const { options } = setup([product("p3"), product("p1"), product("p2")])

    const { products } = await fetchCompareProducts(["p1", "p2", "p3"], options)

    expect(products.map((p) => p.id)).toEqual(["p1", "p2", "p3"])
  })

  it("returns ids absent from the response in missingIds, with no error", async () => {
    const { options } = setup([product("p1"), product("p3")])

    const result = await fetchCompareProducts(["p1", "p2", "p3"], options)

    expect(result.products.map((p) => p.id)).toEqual(["p1", "p3"])
    expect(result.missingIds).toEqual(["p2"])
  })

  it("rejects with the error when the request fails", async () => {
    const client = { list: jest.fn().mockRejectedValue(new Error("boom")) }

    await expect(
      fetchCompareProducts(["p1"], { regionId: "reg_1", client })
    ).rejects.toThrow("boom")
  })

  it("makes no request for an empty ids list", async () => {
    const { client, options } = setup([])

    const result = await fetchCompareProducts([], options)

    expect(client.list).not.toHaveBeenCalled()
    expect(result).toEqual({ products: [], missingIds: [] })
  })
})
