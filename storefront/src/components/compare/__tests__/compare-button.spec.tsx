/**
 * @jest-environment jsdom
 */
/* global window */
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { CompareButton } from "../compare-button"
import { compareStore } from "../../../lib/compare/compare-store"

const getButton = () => screen.getByRole("button", { name: /compare/i })

describe("CompareButton", () => {
  beforeEach(() => {
    compareStore.clear()
    window.localStorage.clear()
  })

  it("shows the Compare label and the not-added state when the id is not in the list", () => {
    // localStorage is empty here: no compare list and no region id.
    // The button must render without either.
    render(<CompareButton productId="prod_1" />)

    const button = getButton()
    expect(button).toHaveTextContent("Compare")
    expect(button).toHaveAttribute("aria-pressed", "false")
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("adds the product on click and shows the added state", async () => {
    render(<CompareButton productId="prod_1" />)

    await userEvent.click(getButton())

    expect(compareStore.getIds()).toEqual(["prod_1"])
    expect(getButton()).toHaveAttribute("aria-pressed", "true")
    expect(getButton()).toHaveTextContent("Added to compare")
  })

  it("leaves the list unchanged and shows the limit message when 4 other products are listed", async () => {
    ;["a", "b", "c", "d"].forEach((id) => compareStore.add(id))
    render(<CompareButton productId="prod_5" />)

    await userEvent.click(getButton())

    expect(compareStore.getIds()).toEqual(["a", "b", "c", "d"])
    expect(screen.getByRole("status")).toHaveTextContent(/up to 4 products/i)
    expect(getButton()).toHaveAttribute("aria-pressed", "false")
  })

  it("leaves the list unchanged and shows no message when the product is already in the list", async () => {
    compareStore.add("prod_1")
    compareStore.add("prod_2")
    render(<CompareButton productId="prod_1" />)

    await userEvent.click(getButton())

    expect(compareStore.getIds()).toEqual(["prod_1", "prod_2"])
    expect(screen.queryByRole("status")).toBeNull()
    expect(getButton()).toHaveAttribute("aria-pressed", "true")
  })

  it("leaves the list unchanged and shows no limit message when the product is already in a list of 4", async () => {
    ;["a", "b", "c", "d"].forEach((id) => compareStore.add(id))
    render(<CompareButton productId="c" />)

    await userEvent.click(getButton())

    expect(compareStore.getIds()).toEqual(["a", "b", "c", "d"])
    expect(screen.queryByRole("status")).toBeNull()
  })
})
