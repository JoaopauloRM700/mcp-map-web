import { describe, expect, it } from "vitest";
import {
  createExplorationGraph,
  getStatePath,
  markStateExplored,
  recordActionAttempt,
  recordTransition
} from "../src/core/exploration-graph.js";
import type { ExplorationAction } from "../src/core/exploration-graph.js";
import type { MappedElement, PageState } from "../src/core/types.js";

function element(partial: Partial<MappedElement> = {}): MappedElement {
  return {
    elementId: "root-button",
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
    capturedAt: "2026-08-17T12:00:00.000Z",
    url: "https://example.com/",
    title: "Example",
    domHash: "fixture-hash",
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
    decisionReason: "test action"
  };
}

describe("exploration graph", () => {
  it("starts with one root state and one frontier state", () => {
    const graph = createExplorationGraph("session-1", state());

    expect(Object.keys(graph.states)).toHaveLength(1);
    expect(graph.rootStateId).toBe(Object.keys(graph.states)[0]);
    expect(graph.frontier).toEqual([graph.rootStateId]);
  });

  it("reuses an equivalent state reached through a tracking-only URL", () => {
    const graph = createExplorationGraph("session-1", state());
    const result = recordTransition(graph, {
      fromStateId: graph.rootStateId,
      action: action("open-menu"),
      afterState: state({ url: "https://example.com/?utm_source=run-2" })
    });

    expect(Object.keys(graph.states)).toHaveLength(1);
    expect(result.outcome).toBe("no_change");
    expect(result.edge.toStateId).toBe(graph.rootStateId);
  });

  it("creates a new state and records a path to it", () => {
    const graph = createExplorationGraph("session-1", state());
    const result = recordTransition(graph, {
      fromStateId: graph.rootStateId,
      action: action("settings"),
      afterState: state({ url: "https://example.com/settings" })
    });

    expect(Object.keys(graph.states)).toHaveLength(2);
    expect(result.outcome).toBe("new_state");
    expect(getStatePath(graph, result.edge.toStateId)).toEqual([graph.rootStateId, result.edge.toStateId]);
    expect(graph.frontier).toContain(result.edge.toStateId);
  });

  it("preserves parallel edges and self-loops", () => {
    const graph = createExplorationGraph("session-1", state());
    const first = recordTransition(graph, {
      fromStateId: graph.rootStateId,
      action: action("first-control"),
      afterState: state()
    });
    const second = recordTransition(graph, {
      fromStateId: graph.rootStateId,
      action: action("second-control"),
      afterState: state()
    });

    expect(first.edge.toStateId).toBe(graph.rootStateId);
    expect(second.edge.toStateId).toBe(graph.rootStateId);
    expect(Object.keys(graph.edges)).toHaveLength(2);
    expect(graph.cycles).toContainEqual([graph.rootStateId, graph.rootStateId]);
  });

  it("records blocked attempts separately from transition edges", () => {
    const graph = createExplorationGraph("session-1", state());
    const attempt = recordActionAttempt(graph, {
      fromStateId: graph.rootStateId,
      action: action("delete"),
      status: "blocked",
      reason: "destructive action"
    });

    expect(attempt.status).toBe("blocked");
    expect(Object.keys(graph.attempts)).toHaveLength(1);
    expect(Object.keys(graph.edges)).toHaveLength(0);

    markStateExplored(graph, graph.rootStateId);
    expect(graph.frontier).toEqual([]);
  });

  it("records a cycle that returns from a new state to its ancestor", () => {
    const graph = createExplorationGraph("session-1", state());
    const next = recordTransition(graph, {
      fromStateId: graph.rootStateId,
      action: action("settings"),
      afterState: state({ url: "https://example.com/settings" })
    });

    recordTransition(graph, {
      fromStateId: next.edge.toStateId,
      action: action("back"),
      afterState: state()
    });

    expect(graph.cycles).toContainEqual([graph.rootStateId, next.edge.toStateId, graph.rootStateId]);
  });
});
