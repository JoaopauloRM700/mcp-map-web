import { describe, expect, it } from "vitest";
import { buildCdpGraphResult, createCdpGraphSession } from "../src/observer/cdp-watcher.js";
import type { MappedElement, PageState } from "../src/core/types.js";

function element(partial: Partial<MappedElement> = {}): MappedElement {
  return {
    elementId: "root-link",
    tag: "a",
    text: "Home",
    role: "link",
    accessibleName: "Home",
    visible: true,
    clickable: true,
    editable: false,
    enabled: true,
    state: {},
    attributes: { href: "/" },
    ...partial
  };
}

function state(partial: Partial<PageState> = {}): PageState {
  return {
    source: "chromium-cdp",
    sessionId: "cdp-session",
    sequence: 0,
    capturedAt: "2026-08-26T12:00:00.000Z",
    url: "https://example.com/",
    title: "Example",
    domHash: "root-hash",
    ariaSnapshot: '- link "Home"',
    mutationCount: 0,
    elements: [element()],
    ...partial
  };
}

describe("CDP graph integration", () => {
  it("records passive snapshot transitions and element memory", () => {
    const initialState = state();
    const nextState = state({
      sequence: 1,
      capturedAt: "2026-08-26T12:00:01.000Z",
      url: "https://example.com/settings",
      title: "Settings",
      domHash: "settings-hash",
      ariaSnapshot: '- heading "Settings"',
      elements: [element({ tag: "h1", role: "heading", text: "Settings", accessibleName: "Settings", clickable: false })]
    });
    const session = createCdpGraphSession(initialState);

    session.observe(nextState, {
      trigger: "cdp_poll",
      origin: "passive",
      metadata: { mutationCount: nextState.mutationCount }
    });

    const result = buildCdpGraphResult(initialState.url, initialState, nextState, [], [], session);
    expect(result.explorationGraph).toBeDefined();
    expect(Object.keys(result.explorationGraph!.states)).toHaveLength(2);
    expect(Object.values(result.explorationGraph!.edges)[0].action.origin).toBe("passive");
    expect(Object.values(result.explorationGraph!.edges)[0].action.actionType).toBe("observation");
    expect(Object.keys(result.explorationGraph!.elements)).toHaveLength(2);
    expect(result.explorationGraph!.frontierMode).toBe("observation");
    expect(result.explorationGraph!.frontier).toEqual([]);
    expect(result.explorationGraph!.decisions).toEqual({});
  });
});
