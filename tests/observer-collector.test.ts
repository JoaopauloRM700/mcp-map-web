import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ExtensionObserverServer, type ExtensionObserverSnapshotPayload } from "../src/observer/collector.js";
import type { MappedElement } from "../src/core/types.js";

let server: ExtensionObserverServer | undefined;

afterEach(async () => {
  await server?.stop();
  server = undefined;
});

describe("extension observer collector", () => {
  it("persists initial and changed extension snapshots", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-map-web-observer-"));
    const outputPath = path.join(dir, "extension-map.json");
    server = new ExtensionObserverServer({
      port: 0,
      outputPath,
      logPath: path.join(dir, "extension-map.log"),
      pageMapDir: path.join(dir, "pages"),
      allowedOrigins: ["https://fixture.test"]
    });
    const info = await server.start();

    const initial = snapshot({
      elements: [element({ text: "Open menu", role: "button", accessibleName: "Open menu" })]
    });
    const response = await fetch(`http://${info.host}:${info.port}/api/snapshot`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(initial)
    });
    expect(response.ok).toBe(true);

    const changed = snapshot({
      sequence: 1,
      trigger: "dom_mutation",
      elements: [
        element({ text: "Open menu", role: "button", accessibleName: "Open menu" }),
        element({ text: "Saved", role: "status", context: "main" })
      ]
    });
    const second = await fetch(`http://${info.host}:${info.port}/api/snapshot`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(changed)
    });
    expect(second.ok).toBe(true);

    const event = await fetch(`http://${info.host}:${info.port}/api/event`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: "browser-extension-observer",
        sessionId: "session_test",
        timestamp: new Date().toISOString(),
        url: "https://fixture.test/",
        type: "click",
        sequence: 4,
        target: "button#menu",
        details: {
          role: "button",
          label: "Open menu",
          input: { value: "not applicable", valueLength: 13, valueCapture: "captured", fieldType: "text" }
        }
      })
    });
    expect(event.ok).toBe(true);

    const persisted = JSON.parse(await fs.readFile(outputPath, "utf8")) as {
      source: string;
      currentState: { elements: MappedElement[] };
      stateChanges: Array<{ types: string[] }>;
      explorationGraph: {
        states: Record<string, unknown>;
        edges: Record<string, { action: { actionType?: string; origin?: string } }>;
        interactions: Record<string, { sequence?: number; eventType?: string; metadata?: { input?: { value?: string } } }>;
        elements: Record<string, unknown>;
      };
    };
    expect(persisted.source).toBe("browser-extension-observer");
    expect(persisted.currentState.elements).toHaveLength(2);
    expect(persisted.stateChanges[0].types).toContain("dom_changed");
    expect(persisted.explorationGraph).toBeDefined();
    expect(Object.keys(persisted.explorationGraph.states)).toHaveLength(2);
    expect(Object.values(persisted.explorationGraph.edges)[0].action.actionType).toBe("observation");
    expect(Object.values(persisted.explorationGraph.edges)[0].action.origin).toBe("manual");
    expect(Object.values(persisted.explorationGraph.interactions).some((item: { eventType?: string }) => item.eventType === "click")).toBe(true);
    const click = Object.values(persisted.explorationGraph.interactions).find((item) => item.eventType === "click");
    expect(click?.sequence).toBeGreaterThan(0);
    expect(click?.metadata?.input?.value).toBe("not applicable");
    expect(Object.keys(persisted.explorationGraph.elements)).toHaveLength(2);
  });

  it("can omit captured input values at the collector boundary", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-map-web-observer-private-"));
    const outputPath = path.join(dir, "extension-map.json");
    server = new ExtensionObserverServer({ port: 0, outputPath, captureInputValues: false, allowedOrigins: ["https://fixture.test"] });
    const info = await server.start();
    await fetch(`http://${info.host}:${info.port}/api/snapshot`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(snapshot({ elements: [element({ id: "name", role: "textbox", tag: "input", editable: true, clickable: false })] }))
    });
    await fetch(`http://${info.host}:${info.port}/api/event`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: "browser-extension-observer",
        sessionId: "session_private",
        timestamp: new Date().toISOString(),
        url: "https://fixture.test/",
        type: "input",
        details: { target: "input#name", input: { value: "should not persist", data: "should not persist", valueLength: 18, valueCapture: "captured", fieldType: "text" } }
      })
    });

    const persisted = JSON.parse(await fs.readFile(outputPath, "utf8")) as { explorationGraph: { interactions: Record<string, { metadata?: { input?: { value?: string; data?: string; valueCapture?: string } } }> } };
    const input = Object.values(persisted.explorationGraph.interactions).find((item) => item.metadata?.input);
    expect(input?.metadata?.input).toMatchObject({ valueCapture: "omitted" });
    expect(input?.metadata?.input?.value).toBeUndefined();
    expect(input?.metadata?.input?.data).toBeUndefined();
  });

  it("does not persist value or incremental input data marked as sensitive", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-map-web-observer-sensitive-"));
    const outputPath = path.join(dir, "extension-map.json");
    server = new ExtensionObserverServer({ port: 0, outputPath, allowedOrigins: ["https://fixture.test"] });
    const info = await server.start();
    await fetch(`http://${info.host}:${info.port}/api/snapshot`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(snapshot({ elements: [element({ id: "password", role: "textbox", tag: "input", type: "password", editable: true, clickable: false })] }))
    });
    await fetch(`http://${info.host}:${info.port}/api/event`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: "browser-extension-observer",
        sessionId: "session_sensitive",
        timestamp: new Date().toISOString(),
        url: "https://fixture.test/",
        type: "input",
        details: { target: "input#password", input: { value: "secret-value", data: "s", valueLength: 12, valueCapture: "masked", fieldType: "password" } }
      })
    });

    const persisted = JSON.parse(await fs.readFile(outputPath, "utf8")) as { explorationGraph: { interactions: Record<string, { metadata?: { input?: { value?: string; data?: string; valueCapture?: string } } }> } };
    const input = Object.values(persisted.explorationGraph.interactions).find((item) => item.metadata?.input);
    expect(input?.metadata?.input).toMatchObject({ valueCapture: "masked" });
    expect(input?.metadata?.input?.value).toBeUndefined();
    expect(input?.metadata?.input?.data).toBeUndefined();
  });
});

function snapshot(partial: Partial<ExtensionObserverSnapshotPayload>): ExtensionObserverSnapshotPayload {
  return {
    source: "browser-extension-observer",
    sessionId: "session_test",
    sequence: 0,
    capturedAt: new Date().toISOString(),
    url: "https://fixture.test/",
    title: "Fixture",
    trigger: "initial",
    mutationCount: 0,
    elements: [],
    ...partial
  };
}

function element(partial: Partial<MappedElement>): MappedElement {
  return {
    elementId: `el_${Math.random().toString(36).slice(2)}`,
    tag: "button",
    text: "",
    visible: true,
    clickable: true,
    editable: false,
    enabled: true,
    state: {},
    attributes: {},
    suggestedCssSelector: "button",
    ...partial
  };
}
