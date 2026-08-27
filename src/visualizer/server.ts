import fs from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExplorationGraph } from "../core/exploration-graph.js";
import { buildGraphViewModel, type GraphViewModel } from "./graph-view-model.js";

const PUBLIC_DIR = fileURLToPath(new URL("./public/", import.meta.url));
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 4173;

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

export interface GraphViewerServerOptions {
  inputPath: string;
  host?: string;
  port?: number;
}

export interface GraphViewerServerInfo {
  host: string;
  port: number;
  url: string;
}

export interface GraphViewerServer {
  start(): Promise<GraphViewerServerInfo>;
  stop(): Promise<void>;
}

interface GraphViewerPayload {
  fileName: string;
  source?: string;
  loadedAt: string;
  graph: GraphViewModel;
}

export function createGraphViewerServer(input: GraphViewerServerOptions): GraphViewerServer {
  const inputPath = path.resolve(input.inputPath);
  const host = input.host ?? DEFAULT_HOST;
  const port = input.port ?? DEFAULT_PORT;
  const server = createServer((request, response) => {
    void handleRequest(request, response, inputPath);
  });

  return {
    start: () => startServer(server, host, port),
    stop: () => stopServer(server)
  };
}

async function handleRequest(request: IncomingMessage, response: ServerResponse, inputPath: string): Promise<void> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendText(response, 405, "Method not allowed");
    return;
  }

  const requestUrl = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  if (requestUrl.pathname === "/api/graph") {
    await handleGraphRequest(response, inputPath);
    return;
  }

  await handleStaticRequest(response, requestUrl.pathname, request.method === "HEAD");
}

async function handleGraphRequest(response: ServerResponse, inputPath: string): Promise<void> {
  try {
    const rawText = await fs.readFile(inputPath, "utf8");
    const raw = JSON.parse(rawText) as unknown;
    const graph = extractGraph(raw);
    const payload: GraphViewerPayload = {
      fileName: path.basename(inputPath),
      source: readStringProperty(raw, "source"),
      loadedAt: new Date().toISOString(),
      graph: buildGraphViewModel(graph)
    };
    sendJson(response, 200, payload);
  } catch (error) {
    if (isFileNotFound(error)) {
      sendJson(response, 404, { error: `Input JSON not found: ${inputPath}` });
      return;
    }

    const message = error instanceof Error ? error.message : String(error);
    sendJson(response, 422, { error: `Invalid graph input: ${message}` });
  }
}

async function handleStaticRequest(response: ServerResponse, pathname: string, headOnly: boolean): Promise<void> {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    sendText(response, 400, "Invalid path");
    return;
  }

  const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  if (relativePath.split("/").includes("..")) {
    sendText(response, 400, "Invalid path");
    return;
  }

  const filePath = path.join(PUBLIC_DIR, relativePath);
  try {
    const content = await fs.readFile(filePath);
    const contentType = CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
    response.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-cache"
    });
    if (headOnly) response.end();
    else response.end(content);
  } catch (error) {
    if (isFileNotFound(error)) sendText(response, 404, "Not found");
    else sendText(response, 500, "Unable to read viewer asset");
  }
}

function extractGraph(raw: unknown): ExplorationGraph {
  const candidate = isRecord(raw) && raw.explorationGraph !== undefined ? raw.explorationGraph : raw;
  if (!isGraph(candidate)) {
    throw new Error("JSON must contain an explorationGraph object or be an ExplorationGraph");
  }
  return candidate;
}

function isGraph(value: unknown): value is ExplorationGraph {
  return isRecord(value)
    && typeof value.sessionId === "string"
    && typeof value.canonicalizationVersion === "string"
    && typeof value.rootStateId === "string"
    && isRecord(value.states)
    && isRecord(value.edges)
    && isRecord(value.attempts)
    && isRecord(value.elements)
    && isRecord(value.interactions)
    && Array.isArray(value.frontier)
    && Array.isArray(value.cycles);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readStringProperty(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  return typeof value[key] === "string" ? value[key] : undefined;
}

function startServer(server: Server, host: string, port: number): Promise<GraphViewerServerInfo> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Graph viewer server did not expose a TCP address"));
        return;
      }
      const displayHost = host.includes(":") ? `[${host}]` : host;
      resolve({ host, port: address.port, url: `http://${displayHost}:${address.port}` });
    };

    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

function stopServer(server: Server): Promise<void> {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body)
  });
  response.end(body);
}

function sendText(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  response.end(body);
}

function isFileNotFound(error: unknown): boolean {
  return isRecord(error) && error.code === "ENOENT";
}
