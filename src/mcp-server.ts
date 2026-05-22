import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { mapWebPage, watchWebPage } from "./core/mapper.js";

const server = new McpServer({
  name: "mcp-map-web",
  version: "0.1.0"
});

server.tool(
  "map_web_page",
  "Map visible and interactive elements from a dynamic web page and return agent-friendly JSON.",
  {
    url: z.string().url().describe("Public http or https URL to analyze."),
    maxInteractions: z.number().int().min(0).max(50).optional().default(8),
    depth: z.number().int().min(0).max(5).optional().default(1),
    screenshots: z.boolean().optional().default(false),
    headless: z.boolean().optional().default(true),
    timeoutMs: z.number().int().min(1000).max(180000).optional().default(30000)
  },
  async (input) => {
    const result = await mapWebPage(input);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2)
        }
      ]
    };
  }
);

server.tool(
  "watch_web_page",
  "Open a visible browser, watch manual interactions for a bounded duration, update an optional JSON file, and return the final mapping.",
  {
    url: z.string().url().describe("Public http or https URL to analyze."),
    durationMs: z.number().int().min(1000).max(24 * 60 * 60 * 1000).optional().default(60000),
    pollIntervalMs: z.number().int().min(250).max(60000).optional().default(1000),
    externalNavigationPolicy: z.enum(["ignore", "follow", "stop"]).optional().default("ignore"),
    outputPath: z.string().optional().describe("Optional JSON file path updated while the watch is running."),
    logPath: z.string().optional().describe("Optional text log path updated while the watch is running."),
    pageMapDir: z.string().optional().describe("Optional directory for per-URL JSON maps."),
    writePageMaps: z.boolean().optional().default(true),
    screenshots: z.boolean().optional().default(false),
    headless: z.boolean().optional().default(false),
    timeoutMs: z.number().int().min(1000).max(180000).optional().default(30000)
  },
  async (input) => {
    const result = await watchWebPage({
      ...input,
      maxInteractions: 0,
      depth: 0
    });
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2)
        }
      ]
    };
  }
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
