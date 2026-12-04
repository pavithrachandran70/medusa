/**
 * @jest-environment jsdom
 */
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { COMPARE_STORAGE_KEY } from "../lib/compare/constants"
import { compareStore, createCompareStore } from "../lib/compare/compare-store"
import { CompareProductView } from "../lib/compare/fetch-compare-products"
import { ComparePage } from "../pages/compare/index"

const createFakeStorage = () => {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string) => {
      return data.has(key) ? (data.get(key) as string) : null
    },
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

const view = (
  id: string,
  overrides: Partial<CompareProductView> = {}
): CompareProductView => ({
  id,
  title: `Title ${id}`,
  image: `https://img.test/${id}.png`,
  price: { amount: 10, currencyCode: "usd", from: false },
  variants: [
    {
      id: `${id}_v1`,
      title: "Medium",
      options: [{ title: "Size", value: "M" }],
    },
  ],
  available: true,
  ...overrides,
})

const setup = (
  ids: string[],
  catalog: Record<string, CompareProductView>,
  storage = createFakeStorage()
) => {
  const store = createCompareStore({ storage, eventTarget: null })
  ids.forEach((id) => store.add(id))

  const fetchProducts = jest.fn(async (requested: readonly string[]) => ({
    products: requested.filter((id) => catalog[id]).map((id) => catalog[id]),
    missingIds: requested.filter((id) => !catalog[id]),
  }))

  const deps = {
    regionId: "reg_1",
    client: { list: jest.fn() },
    publishableKey: "pk_test",
    fetchProducts: fetchProducts as any,
    store,
  }

  return { storage, store, fetchProducts, deps }
}

const columns = () => screen.queryAllByRole("article")

describe("ComparePage", () => {
  it("shows the empty state and no columns for an empty list", () => {
    const { deps, fetchProducts } = setup([], {})

    render(<ComparePage deps={deps} />)

    expect(screen.getByText(/no products selected/i)).toBeInTheDocument()
    expect(columns()).toHaveLength(0)
    expect(fetchProducts).not.toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: /clear all/i })).toBeNull()
  })

  it("shows one column per stored id, in the order of the ids", async () => {
    const catalog = { p3: view("p3"), p1: view("p1"), p2: view("p2") }
    const { deps } = setup(["p1", "p2", "p3"], catalog)

    render(<ComparePage deps={deps} />)

    await waitFor(() => expect(columns()).toHaveLength(3))
    expect(columns().map((c) => c.getAttribute("aria-label"))).toEqual([
      "Title p1",
      "Title p2",
      "Title p3",
    ])
  })

  it("shows image, title, price, variants and availability in each column", async () => {
    const { deps } = setup(["p1"], { p1: view("p1") })

    render(<ComparePage deps={deps} />)

    const column = within(await screen.findByRole("article"))
    expect(column.getByRole("img", { name: "Title p1" })).toHaveAttribute(
      "src",
      "https://img.test/p1.png"
    )
    expect(
      column.getByRole("heading", { name: "Title p1" })
    ).toBeInTheDocument()
    expect(column.getByText(/10\.00/)).toBeInTheDocument()
    expect(column.getByText(/Medium/)).toBeInTheDocument()
    expect(column.getByText(/Size: M/)).toBeInTheDocument()
    expect(column.getByText("Available")).toBeInTheDocument()
  })

  it("keeps an unavailable product on the page and shows Unavailable", async () => {
    const { deps } = setup(["p1"], { p1: view("p1", { available: false }) })

    render(<ComparePage deps={deps} />)

    const column = within(await screen.findByRole("article"))
    expect(column.getByText("Unavailable")).toBeInTheDocument()
  })

  it("shows a no variants message for a product with no variants", async () => {
    const { deps } = setup(["p1"], {
      p1: view("p1", { variants: [], available: false, price: null }),
    })

    render(<ComparePage deps={deps} />)

    const column = within(await screen.findByRole("article"))
    expect(column.getByText(/no variants/i)).toBeInTheDocument()
    expect(column.getByText(/price not available/i)).toBeInTheDocument()
  })

  it("leaves out ids in missingIds with no error and removes them from the list", async () => {
    const { deps, store, storage } = setup(["p1", "gone", "p2"], {
      p1: view("p1"),
      p2: view("p2"),
    })

    render(<ComparePage deps={deps} />)

    await waitFor(() => expect(columns()).toHaveLength(2))
    await waitFor(() => expect(store.getIds()).toEqual(["p1", "p2"]))
    expect(screen.queryByRole("alert")).toBeNull()
    expect(storage.data.get(COMPARE_STORAGE_KEY)).toBe(
      JSON.stringify({ version: 1, ids: ["p1", "p2"] })
    )
  })

  it("removes one product from the page and from storage and keeps the others", async () => {
    const { deps, store, storage, fetchProducts } = setup(["p1", "p2", "p3"], {
      p1: view("p1"),
      p2: view("p2"),
      p3: view("p3"),
    })

    render(<ComparePage deps={deps} />)
    await waitFor(() => expect(columns()).toHaveLength(3))

    await userEvent.click(
      screen.getByRole("button", { name: "Remove Title p2 from comparison" })
    )

    await waitFor(() => expect(columns()).toHaveLength(2))
    expect(columns().map((c) => c.getAttribute("aria-label"))).toEqual([
      "Title p1",
      "Title p3",
    ])
    expect(store.getIds()).toEqual(["p1", "p3"])
    expect(storage.data.get(COMPARE_STORAGE_KEY)).toBe(
      JSON.stringify({ version: 1, ids: ["p1", "p3"] })
    )
    expect(fetchProducts).toHaveBeenCalledTimes(1)
  })

  it("lets a removed product be added again and still refuses a fifth different product at 4", async () => {
    const catalog = {
      a: view("a"),
      b: view("b"),
      c: view("c"),
      d: view("d"),
    }
    const { deps, store } = setup(["a", "b", "c", "d"], catalog)

    render(<ComparePage deps={deps} />)
    await waitFor(() => expect(columns()).toHaveLength(4))

    await userEvent.click(
      screen.getByRole("button", { name: "Remove Title b from comparison" })
    )
    await waitFor(() => expect(columns()).toHaveLength(3))

    expect(store.add("b")).toBe("added")
    await waitFor(() => expect(columns()).toHaveLength(4))
    expect(store.add("e")).toBe("limit_reached")
    expect(store.getIds()).toEqual(["a", "c", "d", "b"])
  })

  it("empties the list and storage with Clear All and shows the empty state", async () => {
    const { deps, store, storage } = setup(["p1", "p2"], {
      p1: view("p1"),
      p2: view("p2"),
    })

    render(<ComparePage deps={deps} />)
    await waitFor(() => expect(columns()).toHaveLength(2))

    await userEvent.click(screen.getByRole("button", { name: /clear all/i }))

    await waitFor(() => expect(columns()).toHaveLength(0))
    expect(screen.getByText(/no products selected/i)).toBeInTheDocument()
    expect(store.getIds()).toEqual([])
    expect(storage.data.get(COMPARE_STORAGE_KEY)).toBe(
      JSON.stringify({ version: 1, ids: [] })
    )
  })

  it("shows one error message with a retry control when the request fails and keeps the stored list", async () => {
    const { deps, store, storage, fetchProducts } = setup(["p1", "p2"], {
      p1: view("p1"),
      p2: view("p2"),
    })
    fetchProducts.mockRejectedValueOnce(new Error("boom"))
    const stored = storage.data.get(COMPARE_STORAGE_KEY)

    render(<ComparePage deps={deps} />)

    expect(await screen.findAllByRole("alert")).toHaveLength(1)
    expect(
      screen.getByRole("button", { name: /try again/i })
    ).toBeInTheDocument()
    expect(columns()).toHaveLength(0)
    expect(store.getIds()).toEqual(["p1", "p2"])
    expect(storage.data.get(COMPARE_STORAGE_KEY)).toBe(stored)

    await userEvent.click(screen.getByRole("button", { name: /try again/i }))

    await waitFor(() => expect(columns()).toHaveLength(2))
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("shows the same products when the page is mounted again on the same storage", async () => {
    const catalog = { p1: view("p1"), p2: view("p2") }
    const first = setup(["p2", "p1"], catalog)

    const { unmount } = render(<ComparePage deps={first.deps} />)
    await waitFor(() => expect(columns()).toHaveLength(2))
    unmount()

    const second = setup([], catalog, first.storage)
    expect(second.store.getIds()).toEqual(["p2", "p1"])

    render(<ComparePage deps={second.deps} />)

    await waitFor(() => expect(columns()).toHaveLength(2))
    expect(columns().map((c) => c.getAttribute("aria-label"))).toEqual([
      "Title p2",
      "Title p1",
    ])
  })

  describe("default props with no stored region (PR review fix)", () => {
    beforeEach(() => {
      window.localStorage.clear()
      compareStore.clear()
    })

    it("shows the empty state and does not throw when the list is empty and no region is stored", () => {
      // No deps and no region_id in localStorage: a fresh browser or device.
      expect(() => render(<ComparePage />)).not.toThrow()

      expect(screen.getByText(/no products selected/i)).toBeInTheDocument()
      expect(columns()).toHaveLength(0)
      expect(screen.queryByRole("alert")).toBeNull()
    })

    it("shows the error with a retry control, does not throw and keeps the list when ids exist but no region is stored", async () => {
      compareStore.add("p1")
      compareStore.add("p2")
      const stored = window.localStorage.getItem(COMPARE_STORAGE_KEY)

      expect(() => render(<ComparePage />)).not.toThrow()

      expect(await screen.findAllByRole("alert")).toHaveLength(1)
      expect(
        screen.getByRole("button", { name: /try again/i })
      ).toBeInTheDocument()
      expect(columns()).toHaveLength(0)
      expect(compareStore.getIds()).toEqual(["p1", "p2"])
      expect(window.localStorage.getItem(COMPARE_STORAGE_KEY)).toBe(stored)
    })
  })
})
