import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createGraphSession } from "../src/core/graph-session.js";
import type { MappedElement, PageState } from "../src/core/types.js";
import { createGraphViewerServer, type GraphViewerServer } from "../src/visualizer/server.js";

let server: GraphViewerServer | undefined;
let temporaryDirectory: string | undefined;

function state(): PageState {
  const element: MappedElement = {
    elementId: "button",
    tag: "button",
    text: "Open",
    role: "button",
    accessibleName: "Open",
    visible: true,
    clickable: true,
    editable: false,
    enabled: true,
    state: {},
    attributes: {}
  };

  return {
    capturedAt: "2026-08-26T12:00:00.000Z",
    url: "https://example.com/",
    title: "Example",
    domHash: "fixture",
    ariaSnapshot: '- button "Open"',
    mutationCount: 0,
    elements: [element]
  };
}

afterEach(async () => {
  await server?.stop();
  server = undefined;
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
  temporaryDirectory = undefined;
});

describe("graph viewer server", () => {
  it("serves the viewer shell and a derived model from a MapResult JSON", async () => {
    temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-map-web-viewer-"));
    const inputPath = path.join(temporaryDirectory, "map.json");
    const session = createGraphSession("server-session", state());
    session.recordEvent({
      trigger: "event:click",
      origin: "manual",
      eventType: "click"
    });
    await fs.writeFile(inputPath, JSON.stringify({
      source: "playwright",
      explorationGraph: session.graph
    }), "utf8");

    server = createGraphViewerServer({ inputPath, port: 0 });
    const info = await server.start();

    const html = await fetch(`${info.url}/`).then((response) => response.text());
    const response = await fetch(`${info.url}/api/graph`);
    const payload = await response.json() as {
      fileName: string;
      source: string;
      graph: { sessionId: string; counts: { states: number; interactions: number } };
    };

    expect(response.status).toBe(200);
    expect(html).toContain("Grafo de exploracao");
    expect(payload).toMatchObject({
      fileName: "map.json",
      source: "playwright",
      graph: {
        sessionId: "server-session",
        counts: { states: 1, interactions: 1 }
      }
    });
  });

  it("returns an actionable error when the input does not contain a graph", async () => {
    temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-map-web-viewer-"));
    const inputPath = path.join(temporaryDirectory, "invalid.json");
    await fs.writeFile(inputPath, JSON.stringify({ source: "playwright" }), "utf8");

    server = createGraphViewerServer({ inputPath, port: 0 });
    const info = await server.start();
    const response = await fetch(`${info.url}/api/graph`);
    const payload = await response.json() as { error: string };

    expect(response.status).toBe(422);
    expect(payload.error).toContain("explorationGraph");
  });
});
