import { describe, expect, it } from "vitest";
import { areEquivalentStates, canonicalizeState } from "../src/core/state-abstraction.js";
import type { MappedElement, PageState } from "../src/core/types.js";

function element(partial: Partial<MappedElement> = {}): MappedElement {
  return {
    elementId: "volatile-element-id",
    tag: "button",
    text: "Open menu",
    role: "button",
    accessibleName: "Open menu",
    id: "generated-9f6c",
    className: "css-hash-4a1b",
    suggestedCssSelector: "button:nth-of-type(1)",
    xpath: "/html/body/button[1]",
    position: { x: 10, y: 20, width: 80, height: 30 },
    visible: true,
    clickable: true,
    editable: false,
    enabled: true,
    state: {},
    attributes: {},
    ...partial
  };
}

function state(partial: Partial<PageState> = {}): PageState {
  return {
    capturedAt: "2026-08-17T12:00:00.000Z",
    url: "https://example.com/dashboard?utm_source=test",
    title: "Dashboard",
    domHash: "unused-in-fixture",
    ariaSnapshot: '- button "Open menu" [ref=e9f6c]',
    mutationCount: 3,
    elements: [element()],
    ...partial
  };
}

describe("state abstraction", () => {
  it("ignores generated ids, geometry, tracking parameters, and accessibility refs", () => {
    const left = state();
    const right = state({
      capturedAt: "2026-08-17T12:00:03.000Z",
      url: "https://example.com/dashboard?utm_campaign=other&utm_source=changed",
      ariaSnapshot: '- button "Open menu" [ref=another-ref]',
      mutationCount: 42,
      elements: [
        element({
          elementId: "another-volatile-id",
          id: "generated-a1e2",
          className: "css-hash-9b20",
          suggestedCssSelector: "button:nth-of-type(3)",
          xpath: "/html/body/div[3]/button",
          position: { x: 140, y: 220, width: 80, height: 30 }
        })
      ]
    });

    expect(areEquivalentStates(left, right)).toBe(true);
    expect(canonicalizeState(left).key).toBe(canonicalizeState(right).key);
  });

  it("distinguishes a meaningful route change", () => {
    expect(areEquivalentStates(state(), state({ url: "https://example.com/settings" }))).toBe(false);
  });

  it("distinguishes a modal or expanded control state", () => {
    const closed = state({ elements: [element({ state: { expanded: false } })] });
    const open = state({
      elements: [
        element({ state: { expanded: true } }),
        element({ role: "dialog", context: "modal", text: "Account settings", accessibleName: "Account settings" })
      ]
    });

    expect(areEquivalentStates(closed, open)).toBe(false);
  });

  it("is independent of element collection order", () => {
    const first = state({ elements: [element({ accessibleName: "A" }), element({ accessibleName: "B" })] });
    const second = state({ elements: [element({ accessibleName: "B" }), element({ accessibleName: "A" })] });

    expect(areEquivalentStates(first, second)).toBe(true);
  });

  it("normalizes timestamps and UUIDs without normalizing meaningful numbers", () => {
    const first = state({ elements: [element({ text: "Updated 2026-08-17T12:00:00.000Z · id 550e8400-e29b-41d4-a716-446655440000" })] });
    const second = state({ elements: [element({ text: "Updated 2026-08-18T09:30:00.000Z · id 6ba7b810-9dad-11d1-80b4-00c04fd430c8" })] });
    const different = state({ elements: [element({ text: "Page 2" })] });

    expect(areEquivalentStates(first, second)).toBe(true);
    expect(areEquivalentStates(first, different)).toBe(false);
  });

  it("marks an unstable observation as ineligible for graph insertion", () => {
    const unstable = state({ stability: "unstable" });

    expect(canonicalizeState(unstable).eligibleForGraph).toBe(false);
  });
});
