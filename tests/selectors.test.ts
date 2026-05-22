import { describe, expect, it } from "vitest";
import { buildPlaywrightSelector, isLikelyStableId } from "../src/core/selectors.js";
import type { MappedElement } from "../src/core/types.js";

function element(partial: Partial<MappedElement>): MappedElement {
  return {
    elementId: "el_test",
    tag: "button",
    text: "",
    visible: true,
    clickable: true,
    editable: false,
    enabled: true,
    state: {},
    attributes: {},
    ...partial
  };
}

describe("selectors", () => {
  it("prioritizes test id selectors", () => {
    expect(buildPlaywrightSelector(element({ attributes: { "data-testid": "save-button" } }))).toBe('getByTestId("save-button")');
  });

  it("uses role and accessible name before css", () => {
    expect(buildPlaywrightSelector(element({ role: "button", accessibleName: "Open menu", suggestedCssSelector: "button:nth-of-type(1)" }))).toBe(
      'getByRole("button", { name: "Open menu" })'
    );
  });

  it("rejects likely generated ids", () => {
    expect(isLikelyStableId("f47ac10b-58cc-4372-a567-0e02b2c3d479")).toBe(false);
    expect(isLikelyStableId("primary-navigation")).toBe(true);
  });
});
