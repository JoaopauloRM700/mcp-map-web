import fs from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { createStateHash, detectStateChange, hasRelevantChange } from "../core/change-detector.js";
import { createGraphSession, type GraphSession } from "../core/graph-session.js";
import { buildActionCandidates } from "../core/safety.js";
import { hashString } from "../core/selectors.js";
import type { MapLog, MapResult, MappedElement, PageState, RuntimeMutation, StateChange } from "../core/types.js";

export interface ExtensionObserverServerOptions {
  host?: string;
  port?: number;
  outputPath?: string;
  logPath?: string;
  pageMapDir?: string;
  writePageMaps?: boolean;
  captureInputValues?: boolean;
  allowedOrigins?: string[];
  onUpdate?: (update: ExtensionObserverUpdate) => void | Promise<void>;
  onLog?: (entry: MapLog) => void | Promise<void>;
}

export interface StartedExtensionObserverServer {
  host: string;
  port: number;
  outputPath?: string;
  logPath?: string;
  pageMapDir?: string;
  allowedOrigins: string[];
}

export interface ExtensionObserverSnapshotPayload {
  source: "browser-extension-observer";
  sessionId: string;
  sequence: number;
  capturedAt: string;
  url: string;
  title: string;
  trigger?: string;
  mutationCount: number;
  ariaSnapshot?: string;
  elements: MappedElement[];
  mutations?: RuntimeMutation[];
}

export interface ExtensionObserverEventPayload {
  source: "browser-extension-observer";
  sessionId: string;
  timestamp: string;
  url: string;
  type: string;
  sequence?: number;
  target?: string;
  details?: Record<string, unknown>;
}

export interface ExtensionObserverUpdate {
  kind: "initial" | "change";
  result: MapResult;
  change?: StateChange;
  logLine: string;
  elementCount: number;
  elementDelta: number;
  url: string;
}

interface NormalizedExtensionObserverServerOptions {
  host: string;
  port: number;
  outputPath: string;
  logPath: string;
  pageMapDir: string;
  writePageMaps: boolean;
  captureInputValues: boolean;
  allowedOrigins: string[];
}

export class ExtensionObserverServer {
  private readonly options: NormalizedExtensionObserverServerOptions;
  private readonly onUpdate?: ExtensionObserverServerOptions["onUpdate"];
  private readonly onLog?: ExtensionObserverServerOptions["onLog"];
  private server?: Server;
  private initialState?: PageState;
  private currentState?: PageState;
  private readonly stateChanges: StateChange[] = [];
  private readonly logs: MapLog[] = [];
  private readonly pendingEvents: ExtensionObserverEventPayload[] = [];
  private graphSession?: GraphSession;
  private sessionId?: string;

  constructor(options: ExtensionObserverServerOptions = {}) {
    this.options = normalizeOptions(options);
    this.onUpdate = options.onUpdate;
    this.onLog = options.onLog;
  }

  async start(): Promise<StartedExtensionObserverServer> {
    if (this.server) {
      return this.startedInfo();
    }

    this.server = createServer((request, response) => {
      this.handleRequest(request, response).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        this.appendLog("warn", `Collector request failed: ${message}`, {
          method: request.method,
          url: request.url
        }).catch(() => undefined);
        this.writeJson(response, 500, {
          error: message
        });
      });
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(this.options.port, this.options.host, () => {
        this.server!.off("error", reject);
        resolve();
      });
    });

    await this.appendLog("info", `Extension observer server listening on http://${this.startedInfo().host}:${this.startedInfo().port}`);
    return this.startedInfo();
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    const server = this.server;
    this.server = undefined;
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await this.appendLog("info", "Extension observer server stopped.");
  }

  getResult(): MapResult | undefined {
    if (!this.initialState || !this.currentState) return undefined;
    return this.buildResult();
  }

  async ingestSnapshot(payload: ExtensionObserverSnapshotPayload): Promise<MapResult> {
    this.assertAllowedUrl(payload.url);
    this.sessionId = payload.sessionId;
    const state = this.toPageState(payload);
    let update: Omit<ExtensionObserverUpdate, "result"> | undefined;

    if (!this.initialState) {
      this.initialState = state;
      this.currentState = state;
      this.graphSession = createGraphSession(payload.sessionId, state, { frontierMode: "observation" });
      for (const event of this.pendingEvents.splice(0)) {
        this.recordExtensionEvent(event);
      }
      const logLine = `Initial extension snapshot captured for ${state.url} (${state.elements.length} elements)`;
      await this.appendLog("info", logLine);
      update = {
        kind: "initial",
        logLine,
        elementCount: state.elements.length,
        elementDelta: state.elements.length,
        url: state.url
      };
    } else {
      const previous = this.currentState ?? this.initialState;
      if (hasRelevantChange(previous, state)) {
        const change = detectStateChange(previous, state, payload.trigger ?? "extension_observer_snapshot", payload.mutations ?? [], this.stateChanges.length + 1);
        this.stateChanges.push(change);
        this.graphSession?.observe(state, {
          trigger: payload.trigger ?? "extension_observer_snapshot",
          origin: "manual",
          metadata: {
            stateChangeId: change.id,
            mutationCount: payload.mutationCount,
            mutationsObserved: payload.mutations?.length ?? 0
          }
        });
        const elementDelta = state.elements.length - previous.elements.length;
        const logLine = formatSnapshotChangeLine(change, state.elements.length, elementDelta);
        await this.appendLog("info", logLine);
        update = {
          kind: "change",
          change,
          logLine,
          elementCount: state.elements.length,
          elementDelta,
          url: state.url
        };
      }
      this.currentState = state;
    }

    const result = this.buildResult();
    await this.persistResult(result);
    if (update) {
      await this.onUpdate?.({ ...update, result });
    }
    return result;
  }

  async ingestEvent(payload: ExtensionObserverEventPayload): Promise<void> {
    this.assertAllowedUrl(payload.url);
    this.sessionId = payload.sessionId;
    if (!this.graphSession) {
      this.pendingEvents.push(payload);
    } else {
      this.recordExtensionEvent(payload);
      if (this.initialState && this.currentState) await this.persistResult(this.buildResult());
    }
    await this.appendLog("info", `Extension event ${payload.type} at ${payload.url}`, {
      target: payload.target,
      details: payload.details
    });
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    this.writeCorsHeaders(response);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);

    if (request.method === "GET" && url.pathname === "/health") {
      this.writeJson(response, 200, { ok: true, source: "browser-extension-observer" });
      return;
    }

    if (request.method === "GET" && url.pathname === "/") {
      this.writeHtml(response, 200, this.statusPageHtml());
      return;
    }

    if (request.method === "GET" && url.pathname === "/state") {
      this.writeJson(response, 200, this.getResult() ?? { source: "browser-extension-observer", status: "waiting_for_snapshot" });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/snapshot") {
      const payload = await readJsonBody<ExtensionObserverSnapshotPayload>(request);
      const result = await this.ingestSnapshot(payload);
      this.writeJson(response, 200, { ok: true, elements: result.currentState.elements.length, changes: result.stateChanges.length });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/event") {
      const payload = await readJsonBody<ExtensionObserverEventPayload>(request);
      await this.ingestEvent(payload);
      this.writeJson(response, 200, { ok: true });
      return;
    }

    this.writeJson(response, 404, { error: "Not found" });
  }

  private toPageState(payload: ExtensionObserverSnapshotPayload): PageState {
    const partial = {
      url: payload.url,
      title: payload.title,
      ariaSnapshot: payload.ariaSnapshot,
      elements: payload.elements
    };

    return {
      source: "browser-extension-observer",
      sessionId: payload.sessionId,
      sequence: payload.sequence,
      capturedAt: payload.capturedAt,
      url: payload.url,
      title: payload.title,
      domHash: createStateHash(partial),
      ariaSnapshot: payload.ariaSnapshot,
      mutationCount: payload.mutationCount,
      elements: payload.elements
    };
  }

  private buildResult(): MapResult {
    const currentState = this.currentState!;
    const graphSession = this.graphSession!;
    const actionsAvailable = buildActionCandidates(currentState, 0);
    return {
      source: "browser-extension-observer",
      sessionId: graphSession.graph.sessionId,
      url: this.initialState!.url,
      analyzedAt: new Date().toISOString(),
      initialState: this.initialState!,
      actionsAvailable,
      stateChanges: this.stateChanges,
      currentState,
      testCandidates: actionsAvailable.slice(0, 20),
      explorationGraph: graphSession.graph,
      artifacts: { screenshots: [] },
      logs: this.logs
    };
  }

  private recordExtensionEvent(payload: ExtensionObserverEventPayload): void {
    this.graphSession?.recordEvent({
      trigger: `event:${payload.type}`,
      origin: "manual",
      eventType: payload.type,
      metadata: {
        url: payload.url,
        eventSequence: payload.sequence,
        target: payload.target,
        ...sanitizeEventDetails(payload.details, this.options.captureInputValues)
      },
      createdAt: payload.timestamp
    });
  }

  private async persistResult(result: MapResult): Promise<void> {
    await fs.mkdir(path.dirname(this.options.outputPath), { recursive: true });
    await fs.writeFile(this.options.outputPath, JSON.stringify(result, null, 2), "utf8");
    if (this.options.writePageMaps) {
      await persistPageMap(result, this.options.pageMapDir);
    }
  }

  private assertAllowedUrl(url: string): void {
    if (this.options.allowedOrigins.includes("*")) return;
    const origin = new URL(url).origin;
    const allowed = this.options.allowedOrigins.some((pattern) => matchesOriginPattern(origin, pattern));
    if (!allowed) {
      throw new Error(`Origin is not allowed by observer server: ${origin}`);
    }
  }

  private async appendLog(level: MapLog["level"], message: string, details?: unknown): Promise<void> {
    const entry: MapLog = {
      timestamp: new Date().toISOString(),
      level,
      message,
      details
    };
    this.logs.push(entry);
    await fs.mkdir(path.dirname(this.options.logPath), { recursive: true });
    await fs.appendFile(this.options.logPath, `[${entry.timestamp}] ${level.toUpperCase()} ${message}\n`, "utf8");
    await this.onLog?.(entry);
  }

  private startedInfo(): StartedExtensionObserverServer {
    const address = this.server?.address();
    const port = typeof address === "object" && address ? address.port : this.options.port;
    return {
      host: this.options.host,
      port,
      outputPath: this.options.outputPath,
      logPath: this.options.logPath,
      pageMapDir: this.options.pageMapDir,
      allowedOrigins: this.options.allowedOrigins
    };
  }

  private writeJson(response: ServerResponse, status: number, value: unknown): void {
    this.writeCorsHeaders(response);
    response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(value));
  }

  private writeHtml(response: ServerResponse, status: number, value: string): void {
    this.writeCorsHeaders(response);
    response.writeHead(status, { "content-type": "text/html; charset=utf-8" });
    response.end(value);
  }

  private writeCorsHeaders(response: ServerResponse): void {
    response.setHeader("access-control-allow-origin", "*");
    response.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
    response.setHeader("access-control-allow-headers", "content-type");
  }

  private statusPageHtml(): string {
    const result = this.getResult();
    const current = result?.currentState;
    return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <title>MCP Map Web Observer</title>
    <style>
      body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 32px; color: #17202a; background: #f7f9fb; }
      main { max-width: 760px; }
      code, pre { background: #eef2f7; border-radius: 6px; padding: 2px 5px; }
      a { color: #1f6feb; }
      .metric { display: inline-block; margin: 8px 12px 8px 0; padding: 8px 10px; background: white; border: 1px solid #d7dee8; border-radius: 6px; }
    </style>
  </head>
  <body>
    <main>
      <h1>MCP Map Web Observer</h1>
      <p>Collector local ativo para a extensao <code>browser-extension-observer</code>.</p>
      <div class="metric">Estado: ${current ? "recebendo snapshots" : "aguardando snapshot"}</div>
      <div class="metric">Elementos: ${current?.elements.length ?? 0}</div>
      <div class="metric">Mudancas: ${result?.stateChanges.length ?? 0}</div>
      <p><a href="/health">/health</a> &middot; <a href="/state">/state</a></p>
      <p>Abra o site alvo em um navegador com a extensao carregada, autorize a origem no popup e recarregue a pagina.</p>
    </main>
  </body>
</html>`;
  }
}

function normalizeOptions(options: ExtensionObserverServerOptions): NormalizedExtensionObserverServerOptions {
  const outputPath = path.resolve(options.outputPath ?? "artifacts/extension-map.json");
  return {
    host: options.host ?? "127.0.0.1",
    port: clamp(options.port ?? 4370, 0, 65535),
    outputPath,
    logPath: path.resolve(options.logPath ?? path.join(path.dirname(outputPath), `${path.basename(outputPath, path.extname(outputPath))}.log`)),
    pageMapDir: path.resolve(options.pageMapDir ?? path.join(path.dirname(outputPath), "extension-pages")),
    writePageMaps: options.writePageMaps ?? true,
    captureInputValues: options.captureInputValues ?? true,
    allowedOrigins: options.allowedOrigins?.length ? options.allowedOrigins : ["*"]
  };
}

async function readJsonBody<T>(request: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 10 * 1024 * 1024) throw new Error("Request body is too large.");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
}

function matchesOriginPattern(origin: string, pattern: string): boolean {
  if (pattern === "*") return true;
  if (pattern.endsWith("*")) return origin.startsWith(pattern.slice(0, -1));
  return origin === pattern;
}

function sanitizeEventDetails(details?: Record<string, unknown>, captureInputValues = true): Record<string, unknown> | undefined {
  if (!details) return undefined;
  const sanitized = Object.fromEntries(
    Object.entries(details).filter(([key]) => !/(^|_)(password|token|secret|cpf|card|email|phone)($|_)/i.test(key))
  );
  const input = sanitized.input;
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const inputDetails = { ...(input as Record<string, unknown>) };
    if (!captureInputValues && inputDetails.valueCapture === "captured") inputDetails.valueCapture = "omitted";
    if (!captureInputValues || inputDetails.valueCapture !== "captured") {
      delete inputDetails.value;
      delete inputDetails.data;
    }
    if (inputDetails.valueCapture === "masked") {
      delete inputDetails.value;
      delete inputDetails.data;
    }
    sanitized.input = inputDetails;
  }
  return sanitized;
}

function formatSnapshotChangeLine(change: StateChange, elementCount: number, elementDelta: number): string {
  const delta = elementDelta === 0 ? "0" : elementDelta > 0 ? `+${elementDelta}` : elementDelta.toString();
  const urlPart = change.beforeUrl !== change.afterUrl ? ` URL: ${change.beforeUrl} -> ${change.afterUrl}.` : "";
  return `${change.summary}${urlPart} (${elementCount} elements, delta ${delta})`;
}

async function persistPageMap(result: MapResult, pageMapDir: string): Promise<void> {
  await fs.mkdir(pageMapDir, { recursive: true });
  const filename = `${slugForUrl(result.currentState.url)}.json`;
  const fullPath = path.join(pageMapDir, filename);
  await fs.writeFile(fullPath, JSON.stringify(result, null, 2), "utf8");

  const indexPath = path.join(pageMapDir, "index.json");
  const index = await readPageMapIndex(indexPath);
  index[result.currentState.url] = {
    file: filename,
    title: result.currentState.title,
    updatedAt: result.currentState.capturedAt,
    elements: result.currentState.elements.length
  };
  await fs.writeFile(indexPath, JSON.stringify(index, null, 2), "utf8");
}

async function readPageMapIndex(indexPath: string): Promise<Record<string, { file: string; title: string; updatedAt: string; elements: number }>> {
  try {
    return JSON.parse(await fs.readFile(indexPath, "utf8")) as Record<string, { file: string; title: string; updatedAt: string; elements: number }>;
  } catch {
    return {};
  }
}

function slugForUrl(url: string): string {
  const parsed = new URL(url);
  const pathname = parsed.pathname.replace(/^\/$/, "root").replace(/^\/+|\/+$/g, "").replace(/\//g, "__") || "root";
  const queryHash = parsed.search || parsed.hash ? `__${hashString(`${parsed.search}${parsed.hash}`).slice(0, 8)}` : "";
  return `${parsed.hostname}${parsed.port ? `_${parsed.port}` : ""}__${pathname}${queryHash}`.replace(/[^a-zA-Z0-9_.-]+/g, "_");
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
