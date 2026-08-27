import { describe, expect, it } from "vitest";
import { createGraphSession } from "../src/core/graph-session.js";
import type { ExplorationAction } from "../src/core/exploration-graph.js";
import type { MappedElement, PageState } from "../src/core/types.js";

function element(partial: Partial<MappedElement> = {}): MappedElement {
  return {
    elementId: "menu-button",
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
    domHash: "root-hash",
    ariaSnapshot: '- button "Open menu"',
    mutationCount: 0,
    elements: [element()],
    ...partial
  };
}

function action(label: string): ExplorationAction {
  return {
    elementId: `${label}-element`,
    label,
    selector: `[data-testid="${label}"]`,
    selectorType: "css",
    risk: "low",
    actionType: "click",
    origin: "automated",
    policy: "B1-graph-novelty",
    decisionReason: "new element at the current frontier"
  };
}

describe("exploration decision history", () => {
  it("persists a selected decision, alternatives, decision tree, and coverage", () => {
    const session = createGraphSession("session-history", state());
    const result = session.transition(
      state({
        capturedAt: "2026-08-26T12:00:01.000Z",
        url: "https://example.com/settings",
        domHash: "settings-hash",
        elements: [element({ accessibleName: "Settings", text: "Settings" })]
      }),
      action("settings"),
      {
        actor: "policy",
        policy: "B1-graph-novelty",
        rationale: "Prefer the highest novelty score among safe candidates.",
        alternatives: [
          { action: action("settings"), rank: 1, score: 0.9, selection: "selected" },
          { action: action("help"), rank: 2, score: 0.4, selection: "not_selected", reason: "lower novelty" }
        ]
      }
    );

    const graph = session.graph;
    const decision = Object.values(graph.decisions)[0];
    const treeNodes = Object.values(graph.decisionTree.nodes);

    expect(decision).toMatchObject({
      actor: "policy",
      policy: "B1-graph-novelty",
      status: "selected",
      resultingStateId: result.target.id,
      alternatives: [{ selection: "selected" }, { selection: "not_selected" }]
    });
    expect(graph.history).toHaveLength(1);
    expect(graph.history[0]).toMatchObject({ type: "decision", stateId: graph.rootStateId });
    expect(treeNodes).toHaveLength(2);
    expect(graph.decisionTree.nodes[graph.decisionTree.currentNodeId].decisionId).toBe(decision.id);
    expect(graph.coverage.decisionIds).toContain(decision.id);
    expect(graph.coverage.discoveredStateIds).toHaveLength(2);
    expect(graph.coverage.executedEdgeIds).toEqual([result.edge.id]);
  });

  it("records a logical backtrack without deleting the original history", () => {
    const session = createGraphSession("session-backtrack", state());
    const result = session.transition(
      state({ url: "https://example.com/settings", domHash: "settings-hash" }),
      action("settings")
    );

    const backtrack = session.backtrackTo(result.target.id, {
      actor: "policy",
      reason: "Return to the known settings state before exploring another branch."
    });

    expect(backtrack.fromStateId).toBe(result.target.id);
    expect(backtrack.toStateId).toBe(result.target.id);
    expect(backtrack.mode).toBe("logical");
    expect(session.currentStateId).toBe(result.target.id);
    expect(Object.keys(session.graph.edges)).toHaveLength(1);
    expect(Object.keys(session.graph.decisions)).toHaveLength(1);
    expect(Object.keys(session.graph.backtracks)).toHaveLength(1);
    expect(session.graph.history.map((item) => item.type)).toEqual(["decision", "backtrack"]);
    expect(session.graph.coverage.backtrackIds).toHaveLength(1);
  });

  it("links a manually observed click to the following observed transition", () => {
    const session = createGraphSession("session-manual", state());
    const interaction = session.recordEvent({
      trigger: "event:click",
      origin: "manual",
      eventType: "click",
      metadata: { target: "button#settings" }
    });

    const result = session.observe(
      state({
        capturedAt: "2026-08-26T12:00:01.000Z",
        url: "https://example.com/settings",
        domHash: "settings-hash"
      }),
      {
        trigger: "event:click",
        origin: "manual",
        eventType: "click"
      }
    );

    const decision = Object.values(session.graph.decisions)[0];
    expect(interaction.decisionId).toBe(decision.id);
    expect(decision).toMatchObject({
      actor: "human",
      status: "observed",
      interactionId: interaction.id,
      resultingStateId: result.target.id,
      edgeId: result.edge.id
    });
    expect(session.graph.history.map((item) => item.type)).toEqual(["decision", "observation"]);
  });

  it("records a browser-history backtrack separately from the observed edge", () => {
    const session = createGraphSession("session-browser-back", state());
    const next = session.transition(
      state({ url: "https://example.com/settings", domHash: "settings-hash" }),
      action("settings")
    );

    session.observe(state({ capturedAt: "2026-08-26T12:00:02.000Z" }), {
      trigger: "event:popstate",
      origin: "passive",
      eventType: "popstate"
    });

    const backtrack = Object.values(session.graph.backtracks)[0];
    expect(backtrack).toMatchObject({
      fromStateId: next.target.id,
      toStateId: session.graph.rootStateId,
      mode: "browser"
    });
    expect(session.currentStateId).toBe(session.graph.rootStateId);
  });
});
