import { describe, expect, it } from "vitest";
import { createGraphSession } from "../src/core/graph-session.js";
import type { MappedElement, PageState } from "../src/core/types.js";

function element(partial: Partial<MappedElement> = {}): MappedElement {
  return {
    elementId: "button-open",
    tag: "button",
    text: "Open",
    role: "button",
    accessibleName: "Open",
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
    title: "Home",
    domHash: "home",
    ariaSnapshot: '- button "Open"',
    mutationCount: 0,
    elements: [
      element(),
      element({
        elementId: "link-elements",
        tag: "a",
        role: "link",
        text: "Elements",
        accessibleName: "Elements",
        id: "elements",
        attributes: { href: "/elements" }
      }),
      element({
        elementId: "input-name",
        tag: "input",
        role: "textbox",
        text: "",
        accessibleName: "Name",
        id: "name",
        editable: true,
        clickable: false
      })
    ],
    ...partial
  };
}

describe("page functionality memory", () => {
  it("derives unverified functionalities and verifies one from an observed interaction", () => {
    const session = createGraphSession("functionality-session", state(), { frontierMode: "observation" });
    const graph = session.graph;
    const homePage = Object.values(graph.pageExplorations)[0];

    expect(homePage).toMatchObject({
      pageKey: "https://example.com/",
      status: "in_progress",
      unverifiedFunctionalityIds: expect.arrayContaining([])
    });
    expect(Object.values(graph.functionalities)).toHaveLength(3);
    expect(Object.values(graph.functionalities).every((item) => item.verificationStatus === "unverified")).toBe(true);

    const interaction = session.recordEvent({
      trigger: "event:click",
      origin: "manual",
      eventType: "click",
      metadata: { target: "a#elements" },
      createdAt: "2026-08-26T12:00:01.000Z"
    });

    const linkFunctionality = Object.values(graph.functionalities).find((item) => item.elementId === "link-elements");
    expect(linkFunctionality).toMatchObject({
      verificationStatus: "verified",
      lastVerificationBasis: "interaction_observed",
      lastVerifiedInteractionId: interaction.id
    });
    expect(graph.functionalityChecks).toHaveLength(1);
    expect(graph.functionalityChecks[0]).toMatchObject({
      functionalityId: linkFunctionality?.id,
      status: "verified",
      basis: "interaction_observed"
    });

    session.recordEvent({
      trigger: "event:click",
      origin: "manual",
      eventType: "click",
      metadata: { target: "button", tag: "button", role: "button", label: "Open" },
      createdAt: "2026-08-26T12:00:02.000Z"
    });
    const buttonFunctionality = Object.values(graph.functionalities).find((item) => item.elementId === "button-open");
    expect(buttonFunctionality?.verificationStatus).toBe("verified");
    expect(graph.functionalityChecks).toHaveLength(2);
  });

  it("closes the previous page and starts the next page independently", () => {
    const initial = state({
      elements: [element({ elementId: "open-next", accessibleName: "Next", text: "Next" })]
    });
    const session = createGraphSession("page-lifecycle-session", initial, { frontierMode: "observation" });

    const result = session.transition(
      state({
        capturedAt: "2026-08-26T12:00:02.000Z",
        url: "https://example.com/next",
        title: "Next",
        domHash: "next",
        elements: [element({ elementId: "finish", accessibleName: "Finish", text: "Finish" })]
      }),
      {
        elementId: "open-next",
        label: "Next",
        selector: "button",
        selectorType: "css",
        risk: "low",
        origin: "automated",
        actionType: "click"
      },
      { actor: "policy", policy: "test-policy", rationale: "Explore the next route" }
    );

    const pages = Object.values(session.graph.pageExplorations);
    const previous = pages.find((page) => page.pageKey === "https://example.com/");
    const next = pages.find((page) => page.pageKey === "https://example.com/next");

    expect(result.target.id).toBe("state_002");
    expect(previous).toMatchObject({ status: "explored", lastLeftStateId: "state_001" });
    expect(next).toMatchObject({ status: "in_progress", stateIds: ["state_002"] });
    expect(session.graph.pageHistory.map((entry) => entry.type)).toEqual(["entered", "left", "entered"]);
    expect(session.graph.coverage.pageKeys).toEqual(["https://example.com/", "https://example.com/next"]);
    expect(session.graph.coverage.verifiedFunctionalityIds).toHaveLength(1);
  });

  it("preserves input text, click metadata, and global interaction order", () => {
    const session = createGraphSession("interaction-details-session", state(), { frontierMode: "observation" });

    const inputInteraction = session.recordEvent({
      trigger: "event:input",
      origin: "manual",
      eventType: "input",
      metadata: {
        target: "input#name",
        tag: "input",
        role: "textbox",
        input: {
          inputType: "insertText",
          value: "Maria",
          valueLength: 5,
          valueCapture: "captured",
          fieldType: "text"
        }
      },
      createdAt: "2026-08-26T12:00:03.000Z"
    });
    const clickInteraction = session.recordEvent({
      trigger: "event:click",
      origin: "manual",
      eventType: "click",
      metadata: {
        target: "button#open",
        click: {
          button: "left",
          clickCount: 2,
          coordinates: { clientX: 40, clientY: 60, pageX: 40, pageY: 60 },
          targetArea: { x: 20, y: 40, width: 100, height: 30 }
        }
      },
      createdAt: "2026-08-26T12:00:04.000Z"
    });

    expect(inputInteraction.sequence).toBe(1);
    expect(clickInteraction.sequence).toBe(2);
    expect(inputInteraction.metadata?.input?.value).toBe("Maria");
    expect(clickInteraction.metadata?.click).toMatchObject({ button: "left", clickCount: 2 });
    expect(clickInteraction.metadata?.click?.targetArea).toEqual({ x: 20, y: 40, width: 100, height: 30 });
  });
});
