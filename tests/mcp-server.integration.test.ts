import http from "node:http";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const shouldRun = process.env.RUN_MCP_TESTS === "1";

describe.skipIf(!shouldRun)("mcp server integration", () => {
  let server: http.Server;
  let url: string;

  beforeAll(async () => {
    server = http.createServer((_, response) => {
      response.setHeader("content-type", "text/html");
      response.end(`<!doctype html>
        <html>
          <body>
            <main>
              <h1>MCP Fixture</h1>
              <button data-testid="open-menu" aria-expanded="false">Open menu</button>
              <div id="updates"></div>
              <script>
                setTimeout(() => {
                  document.getElementById('updates').innerHTML = '<div role="status">MCP live update</div>';
                }, 1200);
              </script>
            </main>
          </body>
        </html>`);
    });

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Could not start fixture server");
    url = `http://127.0.0.1:${address.port}/`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  it("exposes map_web_page over stdio", async () => {
    const command = process.platform === "win32" ? path.resolve("node_modules/.bin/tsx.cmd") : path.resolve("node_modules/.bin/tsx");
    const transport = new StdioClientTransport({
      command,
      args: ["src/mcp-server.ts"],
      cwd: process.cwd(),
      stderr: "pipe"
    });
    const client = new Client({ name: "mcp-map-web-test", version: "0.1.0" });

    try {
      await client.connect(transport);
      const response = await client.callTool({
        name: "map_web_page",
        arguments: {
          url,
          maxInteractions: 0,
          depth: 1,
          screenshots: false,
          headless: true,
          timeoutMs: 10000
        }
      });

      const content = response.content as Array<{ type: string; text?: string }>;
      const first = content[0];
      expect(first.type).toBe("text");
      const parsed = JSON.parse(first.type === "text" ? first.text ?? "{}" : "{}");
      expect(parsed.url).toBe(url);
      expect(parsed.initialState.elements.some((item: { suggestedPlaywrightSelector?: string }) => item.suggestedPlaywrightSelector?.includes("getByTestId"))).toBe(true);

      const watchResponse = await client.callTool({
        name: "watch_web_page",
        arguments: {
          url,
          durationMs: 2200,
          pollIntervalMs: 500,
          outputPath: "artifacts/mcp-live-map.json",
          screenshots: false,
          headless: true,
          timeoutMs: 10000
        }
      });
      const watchContent = watchResponse.content as Array<{ type: string; text?: string }>;
      const watchParsed = JSON.parse(watchContent[0]?.type === "text" ? watchContent[0].text ?? "{}" : "{}");
      expect(watchParsed.stateChanges.length).toBeGreaterThan(0);
      expect(watchParsed.currentState.elements.some((item: { text?: string }) => item.text?.includes("MCP live update"))).toBe(true);
    } finally {
      await client.close();
    }
  }, 20000);
});
