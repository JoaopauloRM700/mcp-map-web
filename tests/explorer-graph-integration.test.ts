import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { explorePage } from "../src/core/explorer.js";
import type { MappedElement, NormalizedMapperOptions, PageState } from "../src/core/types.js";

function element(partial: Partial<MappedElement> = {}): MappedElement {
  return {
    elementId: "settings-button",
    tag: "button",
    text: "Open settings",
    role: "button",
    accessibleName: "Open settings",
    visible: true,
    clickable: true,
    editable: false,
    enabled: true,
    suggestedCssSelector: "#settings",
    state: {},
    attributes: {},
    ...partial
  };
}

function state(partial: Partial<PageState> = {}): PageState {
  return {
    sessionId: "session-test",
    capturedAt: "2026-08-26T12:00:00.000Z",
    url: "https://example.com/",
    title: "Example",
    domHash: "root-hash",
    ariaSnapshot: '- button "Open settings"',
    mutationCount: 0,
    elements: [element()],
    ...partial
  };
}

function options(partial: Partial<NormalizedMapperOptions> = {}): NormalizedMapperOptions {
  return {
    url: "https://example.com/",
    maxInteractions: 1,
    depth: 1,
    screenshots: false,
    captureInputValues: true,
    headless: true,
    timeoutMs: 30000,
    artifactDir: "artifacts",
    viewport: { width: 1366, height: 768 },
    ...partial
  };
}

function successfulPage(): Page {
  const locator = {
    first: () => locator,
    scrollIntoViewIfNeeded: async () => undefined,
    click: async () => undefined
  };
  return {
    locator: () => locator,
    waitForLoadState: async () => undefined,
    waitForTimeout: async () => undefined
  } as unknown as Page;
}

function failingPage(message: string): Page {
  const locator = {
    first: () => locator,
    scrollIntoViewIfNeeded: async () => undefined,
    click: async () => {
      throw new Error(message);
    }
  };
  return {
    locator: () => locator,
    waitForLoadState: async () => undefined,
    waitForTimeout: async () => undefined
  } as unknown as Page;
}

describe("explorer graph integration", () => {
  it("records a graph transition for a successful exploratory click", async () => {
    const initialState = state();
    const afterState = state({
      capturedAt: "2026-08-26T12:00:01.000Z",
      url: "https://example.com/settings",
      title: "Settings",
      domHash: "settings-hash",
      ariaSnapshot: '- heading "Settings"',
      elements: [element({ text: "Settings", role: "heading", accessibleName: "Settings", clickable: false }), element({ elementId: "save-button", text: "Save" })]
    });

    const result = await explorePage(
      successfulPage(),
      initialState,
      options(),
      async () => afterState,
      async () => [],
      async () => [],
      []
    );

    expect(Object.keys(result.explorationGraph.states)).toHaveLength(2);
    expect(Object.keys(result.explorationGraph.edges)).toHaveLength(1);
    expect(Object.keys(result.explorationGraph.attempts)).toHaveLength(1);
    expect(result.explorationGraph.sessionId).toBe("session-test");

    const [edge] = Object.values(result.explorationGraph.edges);
    expect(edge.fromStateId).toBe(result.explorationGraph.rootStateId);
    expect(edge.toStateId).not.toBe(result.explorationGraph.rootStateId);
    expect(edge.action.label).toBe("Open settings");
    expect(edge.action.policy).toBe("safe-sequential-v0");
    expect(edge.action.origin).toBe("automated");
    expect(edge.outcome).toBe("new_state");
    expect(Object.values(result.explorationGraph.decisions)[0].alternatives?.[0]).toMatchObject({
      selection: "selected",
      rank: 1
    });
    expect(Object.keys(result.explorationGraph.elements)).toHaveLength(3);
    expect(Object.keys(result.explorationGraph.interactions)).toHaveLength(1);
  });

  it("records a failed action attempt without creating a transition edge", async () => {
    const result = await explorePage(
      failingPage("element detached before click"),
      state(),
      options(),
      async () => {
        throw new Error("captureState should not run after a failed click");
      },
      async () => [],
      async () => [],
      []
    );

    expect(Object.keys(result.explorationGraph.states)).toHaveLength(1);
    expect(Object.keys(result.explorationGraph.edges)).toHaveLength(0);
    expect(Object.keys(result.explorationGraph.attempts)).toHaveLength(1);

    const [attempt] = Object.values(result.explorationGraph.attempts);
    expect(attempt.status).toBe("failed");
    expect(attempt.fromStateId).toBe(result.explorationGraph.rootStateId);
    expect(attempt.action.label).toBe("Open settings");
    expect(attempt.reason).toContain("element detached before click");
    expect(Object.keys(result.explorationGraph.interactions)).toHaveLength(1);
  });
});
