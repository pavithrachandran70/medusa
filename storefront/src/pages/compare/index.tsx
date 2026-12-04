/* global window */
import { useEffect, useRef, useState, type JSX } from "react"
import {
  fetchCompareProducts,
  type CompareProductPrice,
  type CompareProductView,
  type StoreProductsClient,
} from "../../lib/compare/fetch-compare-products"
import { type CompareStore } from "../../lib/compare/compare-store"
import { useCompare } from "../../lib/compare/use-compare"

const REGION_STORAGE_KEY = "region_id"
const DEFAULT_BACKEND_URL = "http://localhost:9000"

export type ComparePageDeps = {
  regionId: string
  client: StoreProductsClient
  publishableKey?: string
  fetchProducts?: typeof fetchCompareProducts
  store?: CompareStore
}

export type ComparePageProps = {
  deps?: ComparePageDeps
}

type MedusaConstructor = new (config: {
  baseUrl: string
  debug?: boolean
  publishableKey?: string
}) => {
  store: {
    product: StoreProductsClient
  }
}

let storeProductClient: StoreProductsClient | undefined

const readRegionId = (): string | null => {
  if (typeof window === "undefined") {
    return null
  }

  try {
    return window.localStorage.getItem(REGION_STORAGE_KEY)
  } catch {
    return null
  }
}

// The storefront has no SDK module. This follows the storefront guide:
// region id in localStorage, and sdk.store.product from @medusajs/js-sdk.
const getStoreProductClient = (): StoreProductsClient => {
  if (storeProductClient) {
    return storeProductClient
  }

  const publishableKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
  const baseUrl =
    process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || DEFAULT_BACKEND_URL
  const imported = require("@medusajs/js-sdk") as {
    default: MedusaConstructor
  }
  const sdk = new imported.default({
    baseUrl,
    debug: process.env.NODE_ENV === "development",
    publishableKey,
  })

  storeProductClient = sdk.store.product
  return storeProductClient
}

const getDefaultDeps = (): ComparePageDeps => {
  const regionId = readRegionId()

  if (!regionId) {
    throw new Error(
      "No storefront region is selected. The comparison page needs the region id the storefront stored."
    )
  }

  return {
    regionId,
    client: getStoreProductClient(),
  }
}

const formatPrice = (price: CompareProductPrice | null): string => {
  if (price === null) {
    return "Price not available"
  }

  const code = price.currencyCode.toUpperCase()
  let formatted: string

  try {
    formatted = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
    }).format(price.amount)
  } catch {
    formatted = `${price.amount} ${code}`
  }

  if (price.from) {
    return `From ${formatted}`
  }

  return formatted
}

const CompareColumn = ({
  product,
  onRemove,
}: {
  product: CompareProductView
  onRemove: () => void
}): JSX.Element => {
  return (
    <article aria-label={product.title}>
      <img src={product.image} alt={product.title} />
      <h2>{product.title}</h2>
      <p>{formatPrice(product.price)}</p>
      {product.variants.length === 0 ? (
        <p>No variants</p>
      ) : (
        <ul>
          {product.variants.map((variant) => {
            const options = variant.options
              .map((option) => {
                if (!option.title) {
                  return option.value
                }

                return `${option.title}: ${option.value}`
              })
              .join(", ")

            return (
              <li key={variant.id}>
                {variant.title}
                {options ? ` ${options}` : ""}
              </li>
            )
          })}
        </ul>
      )}
      <p>{product.available ? "Available" : "Unavailable"}</p>
      <button
        type="button"
        aria-label={"Remove " + product.title + " from comparison"}
        onClick={onRemove}
      >
        Remove
      </button>
    </article>
  )
}

export function ComparePage({ deps }: ComparePageProps = {}): JSX.Element {
  const { ids, remove, clear } = useCompare(deps?.store)
  const [loaded, setLoaded] = useState<Record<string, CompareProductView>>({})
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const loadedRef = useRef(loaded)
  loadedRef.current = loaded
  const depsRef = useRef(deps)
  depsRef.current = deps

  useEffect(() => {
    const needed = ids.filter((id) => {
      return !(id in loadedRef.current)
    })

    if (!needed.length) {
      setError(false)
      return
    }

    let cancelled = false
    setError(false)

    // Region lookup runs only when there are ids to fetch, and only here.
    // The component body and the empty state never call it.
    let config: ComparePageDeps
    try {
      config = depsRef.current ?? getDefaultDeps()
    } catch {
      if (!cancelled) {
        setError(true)
      }

      return () => {
        cancelled = true
      }
    }

    const fetchProducts = config.fetchProducts ?? fetchCompareProducts

    fetchProducts(needed, {
      regionId: config.regionId,
      client: config.client,
      publishableKey: config.publishableKey,
    })
      .then((result) => {
        if (cancelled) {
          return
        }

        setLoaded((prev) => {
          return {
            ...prev,
            ...Object.fromEntries(
              result.products.map((product) => {
                return [product.id, product]
              })
            ),
          }
        })

        for (const id of result.missingIds) {
          remove(id)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(true)
        }
      })

    return () => {
      cancelled = true
    }
  }, [ids, attempt])

  const rows = ids
    .map((id) => {
      return loaded[id]
    })
    .filter((product): product is CompareProductView => {
      return Boolean(product)
    })
  const pending = ids.some((id) => {
    return !(id in loaded)
  })

  if (ids.length === 0) {
    return (
      <p>
        No products selected for comparison. Use the Compare button on a product
        to add it.
      </p>
    )
  }

  return (
    <div>
      <h1>Compare</h1>
      <button type="button" onClick={clear}>
        Clear All
      </button>
      {error ? (
        <div role="alert">
          We could not load the comparison. Try again.
          <button
            type="button"
            onClick={() => {
              setAttempt((n) => {
                return n + 1
              })
            }}
          >
            Try again
          </button>
        </div>
      ) : pending && rows.length === 0 ? (
        <p role="status">Loading comparison…</p>
      ) : null}
      <div style={{ display: "flex", gap: "1rem" }}>
        {rows.map((product) => {
          return (
            <CompareColumn
              key={product.id}
              product={product}
              onRemove={() => {
                remove(product.id)
              }}
            />
          )
        })}
      </div>
    </div>
  )
}

export default ComparePage
