import { describe, expect, it } from "vitest";
import { createGraphSession } from "../src/core/graph-session.js";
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
    domHash: "fixture-hash",
    ariaSnapshot: '- button "Open menu"',
    mutationCount: 0,
    elements: [element()],
    ...partial
  };
}

describe("graph session", () => {
  it("aggregates elements and records a manual observation transition", () => {
    const session = createGraphSession("session-1", state());

    const recorded = session.observe(state({
      capturedAt: "2026-08-26T12:00:01.000Z",
      url: "https://example.com/",
      elements: [element(), element({ elementId: "dialog", tag: "dialog", role: "dialog", text: "Menu" })]
    }), {
      trigger: "event:click",
      origin: "manual",
      eventType: "click"
    });

    expect(Object.keys(session.graph.states)).toHaveLength(2);
    expect(Object.keys(session.graph.edges)).toHaveLength(1);
    expect(Object.keys(session.graph.attempts)).toHaveLength(1);
    expect(Object.keys(session.graph.elements)).toHaveLength(2);
    expect(Object.keys(session.graph.interactions)).toHaveLength(1);
    expect(Object.values(session.graph.elements).find((item) => item.signature.role === "button")?.seenCount).toBe(2);
    expect(recorded.edge.action.actionType).toBe("observation");
    expect(recorded.edge.action.origin).toBe("manual");
    expect(Object.values(session.graph.attempts)[0].status).toBe("observed");
    expect(session.currentStateId).toBe(recorded.target.id);
  });

  it("keeps an interaction event even when no state transition follows", () => {
    const session = createGraphSession("session-1", state());

    const interaction = session.recordEvent({
      eventType: "focusin",
      trigger: "event:focusin",
      origin: "manual",
      metadata: { target: "input#search" }
    });

    expect(interaction.kind).toBe("observation");
    expect(interaction.status).toBe("observed");
    expect(interaction.eventType).toBe("focusin");
    expect(Object.keys(session.graph.interactions)).toHaveLength(1);
    expect(Object.keys(session.graph.edges)).toHaveLength(0);
  });
});
