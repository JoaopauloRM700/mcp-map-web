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

    const persisted = JSON.parse(await fs.readFile(outputPath, "utf8"));
    expect(persisted.source).toBe("browser-extension-observer");
    expect(persisted.currentState.elements).toHaveLength(2);
    expect(persisted.stateChanges[0].types).toContain("dom_changed");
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
