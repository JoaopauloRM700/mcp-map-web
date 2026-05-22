import { describe, expect, it } from "vitest";
import { buildActionCandidates, isDangerousAction } from "../src/core/safety.js";
import type { MappedElement, PageState } from "../src/core/types.js";

function element(partial: Partial<MappedElement>): MappedElement {
  return {
    elementId: "el_test",
    tag: "button",
    text: "Open menu",
    role: "button",
    visible: true,
    clickable: true,
    editable: false,
    enabled: true,
    suggestedCssSelector: "button",
    state: {},
    attributes: {},
    ...partial
  };
}

function state(elements: MappedElement[]): PageState {
  return {
    capturedAt: new Date().toISOString(),
    url: "https://example.com/",
    title: "Example",
    domHash: "abc",
    mutationCount: 0,
    elements
  };
}

describe("safety", () => {
  it("blocks dangerous destructive labels", () => {
    expect(isDangerousAction(element({ text: "Confirmar exclusao" }))).toBe(true);
    expect(isDangerousAction(element({ text: "Delete account" }))).toBe(true);
  });

  it("allows safe search submit labels", () => {
    expect(isDangerousAction(element({ text: "Search", type: "submit" }))).toBe(false);
  });

  it("does not include external links as action candidates", () => {
    const candidates = buildActionCandidates(
      state([
        element({
          tag: "a",
          role: "link",
          text: "External",
          attributes: { href: "https://external.example/" }
        })
      ])
    );
    expect(candidates).toHaveLength(0);
  });
});
