import { describe, expect, it } from "vitest";
import { createGraphSession } from "../src/core/graph-session.js";
import { buildGraphViewModel } from "../src/visualizer/graph-view-model.js";
import type { MappedElement, PageState } from "../src/core/types.js";
import type { ExplorationGraph } from "../src/core/exploration-graph.js";

function element(partial: Partial<MappedElement> = {}): MappedElement {
  return {
    elementId: "open-menu",
    tag: "button",
    text: "Open menu",
    role: "button",
    accessibleName: "Open menu",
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
    capturedAt: "2026-08-26T12:00:00.000Z",
    url: "https://example.com/",
    title: "Example",
    domHash: "fixture-hash",
    ariaSnapshot: '- button "Open menu"',
    mutationCount: 0,
    elements: [element()],
    ...partial
  };
}

describe("graph view model", () => {
  it("projects states, transitions, attempts and element memory without mutating the graph", () => {
    const session = createGraphSession("session-view", state());
    session.observe(state({
      capturedAt: "2026-08-26T12:00:01.000Z",
      url: "https://example.com/menu",
      title: "Menu",
      elements: [element(), element({ elementId: "dialog", tag: "dialog", role: "dialog", text: "Menu" })]
    }), {
      trigger: "event:click",
      origin: "manual",
      eventType: "click"
    });
    session.recordAttempt({
      fromStateId: session.currentStateId,
      action: {
        elementId: "danger",
        label: "Delete",
        selector: "button.delete",
        selectorType: "css",
        risk: "medium",
        origin: "automated",
        actionType: "click"
      },
      status: "failed",
      reason: "Blocked by safety policy",
      createdAt: "2026-08-26T12:00:02.000Z"
    });

    const graphBefore = JSON.stringify(session.graph);
    const view = buildGraphViewModel(session.graph);

    expect(view.sessionId).toBe("session-view");
    expect(view.rootStateId).toBe("state_001");
    expect(view.nodes).toHaveLength(2);
    expect(view.nodes[0]).toMatchObject({
      id: "state_001",
      label: "S0",
      isRoot: true,
      route: "https://example.com/",
      elementCount: 1
    });
    expect(view.nodes[1]).toMatchObject({
      id: "state_002",
      label: "S1",
      route: "https://example.com/menu",
      elementCount: 2
    });
    expect(view.links).toHaveLength(1);
    expect(view.links[0]).toMatchObject({
      sourceId: "state_001",
      targetId: "state_002",
      origin: "manual",
      outcome: "new_state",
      status: "observed",
      eventType: "click"
    });
    expect(view.decisions).toHaveLength(2);
    expect(view.decisions[0]).toMatchObject({
      actor: "human",
      status: "observed",
      resultingStateId: "state_002"
    });
    expect(view.history).toHaveLength(3);
    expect(view.coverage).toMatchObject({
      decisionCount: 2,
      observationCount: 1,
      discoveredStateIds: ["state_001", "state_002"]
    });
    expect(view.attempts).toHaveLength(2);
    expect(view.attempts.find((attempt) => attempt.status === "failed")).toMatchObject({
      label: "Delete",
      reason: "Blocked by safety policy"
    });
    expect(view.nodes[1].elements).toHaveLength(2);
    expect(view.counts).toEqual({
      states: 2,
      transitions: 1,
      attempts: 2,
      elements: 2,
      interactions: 2,
      functionalities: 3,
      verifiedFunctionalities: 0,
      pages: 2,
      cycles: 0,
      frontier: 2
    });
    expect(JSON.stringify(session.graph)).toBe(graphBefore);
  });

  it("uses explicit passive provenance for observation actions without an origin", () => {
    const session = createGraphSession("session-passive", state());
    session.observe(state({
      capturedAt: "2026-08-26T12:00:01.000Z",
      url: "https://example.com/updated"
    }), {
      trigger: "cdp_poll",
      origin: "passive"
    });

    const view = buildGraphViewModel(session.graph);

    expect(view.links[0].origin).toBe("passive");
    expect(view.links[0].label).toBe("cdp_poll");
  });

  it("keeps legacy graphs viewable without inventing decision history", () => {
    const session = createGraphSession("legacy-view", state());
    const legacyGraph = { ...session.graph } as unknown as Record<string, unknown>;
    delete legacyGraph.decisionTree;
    delete legacyGraph.coverage;

    const view = buildGraphViewModel(legacyGraph as unknown as ExplorationGraph);

    expect(view.decisionTree.rootNodeId).toBe("tree_001");
    expect(Object.keys(view.decisionTree.nodes)).toHaveLength(1);
    expect(view.decisions).toHaveLength(0);
    expect(view.coverage.decisionCount).toBe(0);
  });
});
