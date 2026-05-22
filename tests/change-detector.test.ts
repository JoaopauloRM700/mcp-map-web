import { describe, expect, it } from "vitest";
import { createStateHash, detectStateChange } from "../src/core/change-detector.js";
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
});
