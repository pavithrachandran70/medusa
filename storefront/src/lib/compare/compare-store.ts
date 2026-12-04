/* global window */
import { COMPARE_LIMIT, COMPARE_STORAGE_KEY } from "./constants"

export type CompareState = {
  version: 1
  ids: string[]
}

export type AddResult = "added" | "duplicate" | "limit_reached"

export interface CompareStore {
  getIds(): string[]
  has(productId: string): boolean
  add(productId: string): AddResult
  remove(productId: string): void
  clear(): void
  subscribe(listener: () => void): () => void
}

export type StorageLike = Pick<Storage, "getItem" | "setItem">

export type StorageChangeListener = (event: { key: string | null }) => void

export type StorageEventTargetLike = {
  addEventListener(type: "storage", listener: StorageChangeListener): void
  removeEventListener(type: "storage", listener: StorageChangeListener): void
}

export type CompareStoreOptions = {
  storage?: StorageLike | null
  eventTarget?: StorageEventTargetLike | null
}

const EMPTY_IDS: readonly string[] = Object.freeze([])

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null
}

const isStringArray = (value: unknown): value is string[] => {
  return (
    Array.isArray(value) &&
    value.every((id) => {
      return typeof id === "string"
    })
  )
}

const sameIds = (
  left: readonly string[],
  right: readonly string[]
): boolean => {
  return (
    left.length === right.length &&
    left.every((id, index) => {
      return id === right[index]
    })
  )
}

const parseStoredIds = (raw: string): readonly string[] => {
  let parsed: unknown

  try {
    parsed = JSON.parse(raw)
  } catch {
    return EMPTY_IDS
  }

  if (!isRecord(parsed) || parsed.version !== 1 || !isStringArray(parsed.ids)) {
    return EMPTY_IDS
  }

  const unique: string[] = []
  const seen = new Set<string>()

  for (const id of parsed.ids) {
    if (seen.has(id)) {
      continue
    }

    seen.add(id)
    unique.push(id)
  }

  return Object.freeze(unique.slice(0, COMPARE_LIMIT))
}

const loadIds = (storage: StorageLike | null): readonly string[] => {
  if (!storage) {
    return EMPTY_IDS
  }

  let raw: string | null

  try {
    raw = storage.getItem(COMPARE_STORAGE_KEY)
  } catch {
    return EMPTY_IDS
  }

  if (raw === null) {
    return EMPTY_IDS
  }

  return parseStoredIds(raw)
}

const getDefaultStorage = (): StorageLike | null => {
  if (typeof window === "undefined") {
    return null
  }

  try {
    return window.localStorage
  } catch {
    return null
  }
}

const getDefaultEventTarget = (): StorageEventTargetLike | null => {
  if (typeof window === "undefined") {
    return null
  }

  return window as unknown as StorageEventTargetLike
}

const notify = (listeners: Set<() => void>) => {
  for (const listener of Array.from(listeners)) {
    listener()
  }
}

export function createCompareStore(
  options?: CompareStoreOptions
): CompareStore {
  const storage =
    options?.storage === undefined ? getDefaultStorage() : options.storage
  const eventTarget =
    options?.eventTarget === undefined
      ? getDefaultEventTarget()
      : options.eventTarget

  let ids = loadIds(storage)
  const listeners = new Set<() => void>()

  const persist = () => {
    if (!storage) {
      return
    }

    try {
      const state: CompareState = {
        version: 1,
        ids: ids as string[],
      }
      storage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(state))
    } catch {
      // Full, blocked, or private storage. Keep the list for this page.
    }
  }

  const commit = (next: string[]) => {
    ids = Object.freeze(next)
    persist()
    notify(listeners)
  }

  const onStorageEvent = (event: { key: string | null }) => {
    if (event.key !== COMPARE_STORAGE_KEY && event.key !== null) {
      return
    }

    const next = loadIds(storage)

    if (sameIds(next, ids)) {
      return
    }

    ids = next
    notify(listeners)
  }

  if (eventTarget) {
    eventTarget.addEventListener("storage", onStorageEvent)
  }

  return {
    getIds() {
      return ids as string[]
    },
    has(productId: string) {
      return ids.includes(productId)
    },
    add(productId: string): AddResult {
      if (ids.includes(productId)) {
        return "duplicate"
      }

      if (ids.length >= COMPARE_LIMIT) {
        return "limit_reached"
      }

      commit([...ids, productId])
      return "added"
    },
    remove(productId: string) {
      if (!ids.includes(productId)) {
        return
      }

      commit(
        ids.filter((id) => {
          return id !== productId
        })
      )
    },
    clear() {
      if (ids.length === 0) {
        return
      }

      commit([])
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export const compareStore: CompareStore = createCompareStore()
