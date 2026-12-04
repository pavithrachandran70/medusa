import { COMPARE_LIMIT, COMPARE_STORAGE_KEY } from "../constants"
import {
  createCompareStore,
  type StorageChangeListener,
} from "../compare-store"

const createFakeStorage = (initial: Record<string, string> = {}) => {
  const data = new Map<string, string>(Object.entries(initial))
  const writes: string[] = []
  return {
    data,
    writes,
    getItem: (key: string) => {
      return data.has(key) ? (data.get(key) as string) : null
    },
    setItem: (key: string, value: string) => {
      writes.push(value)
      data.set(key, value)
    },
  }
}

const createFakeEventTarget = () => {
  const listeners = new Set<StorageChangeListener>()
  return {
    addEventListener: (_type: "storage", listener: StorageChangeListener) => {
      listeners.add(listener)
    },
    removeEventListener: (
      _type: "storage",
      listener: StorageChangeListener
    ) => {
      listeners.delete(listener)
    },
    emit: (key: string | null) => {
      listeners.forEach((listener) => {
        listener({ key })
      })
    },
  }
}

const setup = (initial: Record<string, string> = {}) => {
  const storage = createFakeStorage(initial)
  const eventTarget = createFakeEventTarget()
  const store = createCompareStore({ storage, eventTarget })
  return { storage, eventTarget, store }
}

const fill = (store: ReturnType<typeof createCompareStore>, ids: string[]) => {
  ids.forEach((id) => {
    store.add(id)
  })
}

describe("compare store", () => {
  it("adds a new id, appends it and writes the storage key", () => {
    const { store, storage } = setup()

    expect(store.add("prod_1")).toBe("added")
    expect(store.getIds()).toEqual(["prod_1"])
    expect(store.has("prod_1")).toBe(true)
    expect(storage.data.get(COMPARE_STORAGE_KEY)).toBe(
      JSON.stringify({ version: 1, ids: ["prod_1"] })
    )

    expect(store.add("prod_2")).toBe("added")
    expect(store.getIds()).toEqual(["prod_1", "prod_2"])
  })

  it("refuses a fifth, different id with limit_reached", () => {
    const { store } = setup()
    fill(store, ["a", "b", "c", "d"])

    expect(store.add("e")).toBe("limit_reached")
    expect(store.getIds()).toEqual(["a", "b", "c", "d"])
    expect(store.getIds()).toHaveLength(COMPARE_LIMIT)
  })

  it("returns duplicate for an id already present when fewer than 4 are listed", () => {
    const { store, storage } = setup()
    fill(store, ["a", "b"])
    const writesBefore = storage.writes.length

    expect(store.add("a")).toBe("duplicate")
    expect(store.getIds()).toEqual(["a", "b"])
    expect(storage.writes.length).toBe(writesBefore)
  })

  it("returns duplicate, not limit_reached, for an id already present at 4", () => {
    const { store } = setup()
    fill(store, ["a", "b", "c", "d"])

    expect(store.add("c")).toBe("duplicate")
    expect(store.getIds()).toEqual(["a", "b", "c", "d"])
  })

  it("removes only the given id and persists; removing an absent id changes nothing", () => {
    const { store, storage } = setup()
    fill(store, ["a", "b", "c"])

    store.remove("b")
    expect(store.getIds()).toEqual(["a", "c"])
    expect(storage.data.get(COMPARE_STORAGE_KEY)).toBe(
      JSON.stringify({ version: 1, ids: ["a", "c"] })
    )

    const writesBefore = storage.writes.length
    store.remove("zzz")
    expect(store.getIds()).toEqual(["a", "c"])
    expect(storage.writes.length).toBe(writesBefore)

    // a removed product can be added again
    expect(store.add("b")).toBe("added")
    expect(store.getIds()).toEqual(["a", "c", "b"])
  })

  it("clears the list and writes an empty ids list", () => {
    const { store, storage } = setup()
    fill(store, ["a", "b"])

    store.clear()
    expect(store.getIds()).toEqual([])
    expect(storage.data.get(COMPARE_STORAGE_KEY)).toBe(
      JSON.stringify({ version: 1, ids: [] })
    )
  })

  it("loads the same ids in the same order in a new store on the same storage", () => {
    const storage = createFakeStorage()
    const first = createCompareStore({ storage, eventTarget: null })
    fill(first, ["p2", "p1", "p3"])

    const second = createCompareStore({ storage, eventTarget: null })
    expect(second.getIds()).toEqual(["p2", "p1", "p3"])
  })

  it("does not bring products back after remove or clear", () => {
    const storage = createFakeStorage()
    const first = createCompareStore({ storage, eventTarget: null })
    fill(first, ["a", "b", "c"])

    first.remove("b")
    expect(createCompareStore({ storage, eventTarget: null }).getIds()).toEqual(
      ["a", "c"]
    )

    first.clear()
    expect(createCompareStore({ storage, eventTarget: null }).getIds()).toEqual(
      []
    )
  })

  it("starts with an empty list on empty storage", () => {
    const { store } = setup()
    expect(store.getIds()).toEqual([])
    expect(store.has("a")).toBe(false)
  })

  it("resets to empty without throwing on invalid stored data", () => {
    const invalid = [
      "{not json",
      JSON.stringify({ version: 2, ids: ["a"] }),
      JSON.stringify({ version: 1, ids: "a" }),
      JSON.stringify({ version: 1, ids: ["a", 1] }),
    ]

    invalid.forEach((raw) => {
      expect(() => {
        const { store } = setup({ [COMPARE_STORAGE_KEY]: raw })
        expect(store.getIds()).toEqual([])
      }).not.toThrow()
    })
  })

  it("removes duplicates on load and keeps the first 4", () => {
    const { store } = setup({
      [COMPARE_STORAGE_KEY]: JSON.stringify({
        version: 1,
        ids: ["a", "b", "a", "c", "d", "e"],
      }),
    })

    expect(store.getIds()).toEqual(["a", "b", "c", "d"])
  })

  it("keeps the list in memory and does not throw when storage writes throw", () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError")
      },
    }
    const store = createCompareStore({ storage, eventTarget: null })

    expect(() => store.add("a")).not.toThrow()
    expect(store.getIds()).toEqual(["a"])
    expect(() => store.clear()).not.toThrow()
    expect(store.getIds()).toEqual([])
  })

  it("reloads the list and notifies subscribers on a storage event for the key", () => {
    const { store, storage, eventTarget } = setup()
    let calls = 0
    store.subscribe(() => {
      calls += 1
    })

    storage.data.set(
      COMPARE_STORAGE_KEY,
      JSON.stringify({ version: 1, ids: ["x", "y"] })
    )

    eventTarget.emit("some_other_key")
    expect(store.getIds()).toEqual([])
    expect(calls).toBe(0)

    eventTarget.emit(COMPARE_STORAGE_KEY)
    expect(store.getIds()).toEqual(["x", "y"])
    expect(calls).toBe(1)
  })

  it("calls a subscribed listener on change and not after unsubscribing", () => {
    const { store } = setup()
    let calls = 0
    const unsubscribe = store.subscribe(() => {
      calls += 1
    })

    store.add("a")
    expect(calls).toBe(1)

    unsubscribe()
    store.add("b")
    expect(calls).toBe(1)
  })
})
