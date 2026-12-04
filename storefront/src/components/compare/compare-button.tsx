/* global HTMLButtonElement */
import { useState, type JSX, type MouseEvent } from "react"
import { COMPARE_LIMIT } from "../../lib/compare/constants"
import { useCompare } from "../../lib/compare/use-compare"

export type CompareButtonProps = {
  productId: string
}

export function CompareButton({ productId }: CompareButtonProps): JSX.Element {
  const { has, add } = useCompare()
  const [limitReached, setLimitReached] = useState(false)
  const added = has(productId)

  const handleClick = (event: MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    const result = add(productId)
    setLimitReached(result === "limit_reached")
  }

  return (
    <>
      <button type="button" aria-pressed={added} onClick={handleClick}>
        {added ? "Added to compare" : "Compare"}
      </button>
      {limitReached && !added ? (
        <p role="status">
          You can compare up to {COMPARE_LIMIT} products. Remove one to add
          another.
        </p>
      ) : null}
    </>
  )
}
