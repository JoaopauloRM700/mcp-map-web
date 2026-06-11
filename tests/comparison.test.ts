import { describe, expect, it } from "vitest";
import type { MapResult, MappedElement, PageState } from "../src/core/types.js";
import { createStateHash } from "../src/core/change-detector.js";
import { compareMappingResults } from "../src/observer/comparison.js";

describe("mapping comparison", () => {
  it("summarizes common and distinct elements between mapping sources", () => {
    const playwright = result("playwright", [
      element({ tag: "button", role: "button", accessibleName: "Open" }),
      element({ tag: "a", role: "link", accessibleName: "Docs" })
    ]);
    const extension = result("browser-extension-observer", [
      element({ tag: "button", role: "button", accessibleName: "Open" }),
      element({ tag: "input", role: "textbox", accessibleName: "Search" })
    ]);

    const comparison = compareMappingResults(playwright, extension);

    expect(comparison.summary.leftElements).toBe(2);
    expect(comparison.summary.rightElements).toBe(2);
    expect(comparison.summary.commonElements).toBe(1);
    expect(comparison.summary.onlyLeft).toBe(1);
    expect(comparison.summary.onlyRight).toBe(1);
  });
});

function result(source: MapResult["source"], elements: MappedElement[]): MapResult {
  const pageState = state(source, elements);
  return {
    source,
    url: pageState.url,
    analyzedAt: new Date().toISOString(),
    initialState: pageState,
    actionsAvailable: [],
    stateChanges: [],
    currentState: pageState,
    testCandidates: [],
    artifacts: { screenshots: [] },
    logs: []
  };
}

function state(source: PageState["source"], elements: MappedElement[]): PageState {
  const partial = {
    url: "https://example.com/",
    title: "Example",
    ariaSnapshot: "",
    elements
  };
  return {
    source,
    capturedAt: new Date().toISOString(),
    url: partial.url,
    title: partial.title,
    domHash: createStateHash(partial),
    ariaSnapshot: partial.ariaSnapshot,
    mutationCount: 0,
    elements
  };
}

function element(partial: Partial<MappedElement>): MappedElement {
  return {
    elementId: `el_${partial.tag}_${partial.accessibleName}`,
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
