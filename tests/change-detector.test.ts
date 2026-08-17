import { describe, expect, it } from "vitest";
import { createStateHash, detectStateChange, hasRelevantChange } from "../src/core/change-detector.js";
import type { MappedElement, PageState } from "../src/core/types.js";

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

function state(partial: Partial<PageState>): PageState {
  const base = {
    capturedAt: new Date().toISOString(),
    url: "https://example.com/",
    title: "Example",
    ariaSnapshot: "",
    mutationCount: 0,
    elements: [] as MappedElement[]
  };
  const merged = { ...base, ...partial };
  return {
    ...merged,
    domHash: createStateHash(merged)
  };
}

describe("change detector", () => {
  it("detects modal opening and dom change", () => {
    const before = state({ elements: [element({ text: "Open" })] });
    const after = state({ elements: [element({ text: "Open" }), element({ role: "dialog", context: "modal", text: "Modal content" })] });
    const change = detectStateChange(before, after, "Open");
    expect(change.types).toContain("modal_opened");
    expect(change.types).toContain("dom_changed");
  });

  it("detects route changes", () => {
    const before = state({ url: "https://example.com/" });
    const after = state({ url: "https://example.com/dashboard" });
    const change = detectStateChange(before, after, "Dashboard");
    expect(change.types).toContain("route_changed");
  });

  it("uses canonical identity for equivalent interface observations", () => {
    const first = state({
      url: "https://example.com/dashboard?utm_source=first",
      ariaSnapshot: '- button "Open menu" [ref=first-ref]',
      elements: [element({ id: "generated-first", position: { x: 10, y: 20, width: 80, height: 30 } })]
    });
    const second = state({
      url: "https://example.com/dashboard?utm_source=second",
      ariaSnapshot: '- button "Open menu" [ref=second-ref]',
      elements: [element({ id: "generated-second", position: { x: 140, y: 220, width: 80, height: 30 } })]
    });
    const modal = state({
      url: "https://example.com/dashboard",
      elements: [element({}), element({ role: "dialog", context: "modal", text: "Settings" })]
    });

    expect(createStateHash(first)).toBe(createStateHash(second));
    expect(createStateHash(first)).not.toBe(createStateHash(modal));
    expect(hasRelevantChange(first, second)).toBe(false);
    expect(detectStateChange(first, second, "tracking-only-change").types).toEqual(["no_relevant_change"]);
  });
});
