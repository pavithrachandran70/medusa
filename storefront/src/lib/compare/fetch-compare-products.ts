export const PLACEHOLDER_IMAGE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'%3E%3Crect width='64' height='64' fill='%23e5e5e5'/%3E%3C/svg%3E"

export const COMPARE_PRODUCT_FIELDS = [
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
] as const

export type StoreVariantRaw = {
  id: string
  title?: string | null
  options?:
    { value: string; option?: { title?: string | null } | null }[] | null
  calculated_price?: {
    calculated_amount?: number | null
    currency_code?: string | null
  } | null
  inventory_quantity?: number | null
  manage_inventory?: boolean | null
  allow_backorder?: boolean | null
}

export type StoreProductRaw = {
  id: string
  title: string
  handle?: string | null
  thumbnail?: string | null
  images?: { url: string }[] | null
  variants?: StoreVariantRaw[] | null
}

export type StoreProductsClient = {
  list(
    query: Record<string, unknown>,
    headers?: Record<string, string>
  ): Promise<{ products: StoreProductRaw[] }>
}

export type CompareFetchOptions = {
  regionId: string
  client: StoreProductsClient
  publishableKey?: string
  placeholderImage?: string
}

export type CompareProductPrice = {
  amount: number
  currencyCode: string
  from: boolean
}

export type CompareVariantView = {
  id: string
  title: string
  options: { title: string; value: string }[]
}

export type CompareProductView = {
  id: string
  title: string
  image: string
  price: CompareProductPrice | null
  variants: CompareVariantView[]
  available: boolean
}

export type CompareFetchResult = {
  products: CompareProductView[]
  missingIds: string[]
}

const uniqueInOrder = (ids: readonly string[]): string[] => {
  const seen = new Set<string>()
  const uniqueIds: string[] = []

  for (const id of ids) {
    if (seen.has(id)) {
      continue
    }
    seen.add(id)
    uniqueIds.push(id)
  }

  return uniqueIds
}

const isNonEmptyString = (value: unknown): value is string => {
  return typeof value === "string" && value.length > 0
}

const pickImage = (raw: StoreProductRaw, placeholder: string): string => {
  if (isNonEmptyString(raw.thumbnail)) {
    return raw.thumbnail
  }

  const firstImageUrl = raw.images?.[0]?.url
  if (isNonEmptyString(firstImageUrl)) {
    return firstImageUrl
  }

  return placeholder
}

const buildPrice = (
  variants: StoreVariantRaw[]
): CompareProductPrice | null => {
  const priced: { amount: number; currencyCode: string }[] = []

  for (const variant of variants) {
    const amount = variant.calculated_price?.calculated_amount
    if (typeof amount !== "number") {
      continue
    }

    priced.push({
      amount,
      currencyCode: variant.calculated_price?.currency_code ?? "",
    })
  }

  if (!priced.length) {
    return null
  }

  const lowest = priced.reduce((current, entry) => {
    return entry.amount < current.amount ? entry : current
  })
  const from = priced.some((entry) => entry.amount !== lowest.amount)

  return {
    amount: lowest.amount,
    currencyCode: lowest.currencyCode,
    from,
  }
}

const buildVariants = (variants: StoreVariantRaw[]): CompareVariantView[] => {
  return variants.map((variant) => ({
    id: variant.id,
    title: variant.title ?? "",
    options: (variant.options ?? []).map((option) => ({
      title: option.option?.title ?? "",
      value: option.value,
    })),
  }))
}

const isVariantAvailable = (variant: StoreVariantRaw): boolean => {
  return (
    variant.manage_inventory === false ||
    variant.allow_backorder === true ||
    (variant.inventory_quantity ?? 0) > 0
  )
}

const isProductAvailable = (variants: StoreVariantRaw[]): boolean => {
  return variants.some(isVariantAvailable)
}

const toCompareProductView = (
  raw: StoreProductRaw,
  placeholder: string
): CompareProductView => {
  const variants = raw.variants ?? []

  return {
    id: raw.id,
    title: raw.title,
    image: pickImage(raw, placeholder),
    price: buildPrice(variants),
    variants: buildVariants(variants),
    available: isProductAvailable(variants),
  }
}

export const fetchCompareProducts = async (
  ids: readonly string[],
  options: CompareFetchOptions
): Promise<CompareFetchResult> => {
  const uniqueIds = uniqueInOrder(ids)
  if (!uniqueIds.length) {
    return { products: [], missingIds: [] }
  }

  const headers = options.publishableKey
    ? { "x-publishable-api-key": options.publishableKey }
    : undefined

  const response = await options.client.list(
    {
      id: uniqueIds,
      region_id: options.regionId,
      fields: COMPARE_PRODUCT_FIELDS.join(","),
      limit: uniqueIds.length,
    },
    headers
  )

  const requested = new Set(uniqueIds)
  const byId = new Map<string, StoreProductRaw>()
  for (const product of response.products ?? []) {
    if (requested.has(product.id)) {
      byId.set(product.id, product)
    }
  }

  const products: CompareProductView[] = []
  const missingIds: string[] = []
  const placeholder = options.placeholderImage ?? PLACEHOLDER_IMAGE

  for (const id of uniqueIds) {
    const raw = byId.get(id)
    if (raw) {
      products.push(toCompareProductView(raw, placeholder))
    } else {
      missingIds.push(id)
    }
  }

  return { products, missingIds }
}
