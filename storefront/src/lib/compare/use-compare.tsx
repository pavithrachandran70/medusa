import { useCallback, useSyncExternalStore } from "react"
import {
  compareStore,
  type AddResult,
  type CompareStore,
} from "./compare-store"

const SERVER_IDS: readonly string[] = Object.freeze([])

const getServerIds = (): readonly string[] => {
  return SERVER_IDS
}

export type UseCompareResult = {
  ids: readonly string[]
  has: (productId: string) => boolean
  add: (productId: string) => AddResult
  remove: (productId: string) => void
  clear: () => void
}

export function useCompare(
  store: CompareStore = compareStore
): UseCompareResult {
  const ids = useSyncExternalStore<readonly string[]>(
    store.subscribe,
    store.getIds,
    getServerIds
  )

  const has = useCallback(
    (productId: string) => {
      return ids.includes(productId)
    },
    [ids]
  )

  return {
    ids,
    has,
    add: store.add,
    remove: store.remove,
    clear: store.clear,
  }
}
