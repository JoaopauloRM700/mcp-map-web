import fs from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { createStateHash, detectStateChange, hasRelevantChange } from "./change-detector.js";
import { explorePage } from "./explorer.js";
import { extractElements } from "./extractor.js";
import { buildActionCandidates } from "./safety.js";
import { hashString } from "./selectors.js";
import type {
  MapLog,
  MapResult,
  MapperOptions,
  NormalizedMapperOptions,
  NormalizedWatchOptions,
  PageState,
  RuntimeMutation,
  StateChange,
  WatchOptions
} from "./types.js";

export function normalizeOptions(input: MapperOptions): NormalizedMapperOptions {
  if (!input.url) throw new Error("Missing required option: url");
  const parsed = new URL(input.url);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Only http and https URLs are supported.");
  }

  return {
    url: parsed.toString(),
    maxInteractions: clamp(input.maxInteractions ?? 8, 0, 50),
    depth: clamp(input.depth ?? 1, 0, 5),
    screenshots: input.screenshots ?? false,
    headless: input.headless ?? true,
    timeoutMs: clamp(input.timeoutMs ?? 30000, 1000, 180000),
    artifactDir: input.artifactDir ?? path.resolve(process.cwd(), "artifacts"),
    viewport: input.viewport ?? { width: 1366, height: 768 }
  };
}

export function normalizeWatchOptions(input: WatchOptions): NormalizedWatchOptions {
  const options = normalizeOptions({
    ...input,
    headless: input.headless ?? false,
    maxInteractions: input.maxInteractions ?? 0
  });

  return {
    ...options,
    durationMs: clamp(input.durationMs ?? 0, 0, 24 * 60 * 60 * 1000),
    pollIntervalMs: clamp(input.pollIntervalMs ?? 1000, 250, 60000),
    externalNavigationPolicy: input.externalNavigationPolicy ?? "ignore",
    logPath: input.logPath ? path.resolve(input.logPath) : defaultLogPath(input.outputPath),
    pageMapDir: input.pageMapDir ? path.resolve(input.pageMapDir) : defaultPageMapDir(input.outputPath),
    writePageMaps: input.writePageMaps ?? true
  };
}

export async function mapWebPage(input: MapperOptions): Promise<MapResult> {
  const options = normalizeOptions(input);
  const logs: MapLog[] = [];
  const screenshots: string[] = [];
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;

  try {
    browser = await chromium.launch({ headless: options.headless });
    context = await browser.newContext({
      viewport: options.viewport,
      ignoreHTTPSErrors: true
    });

    const page = await context.newPage();
    await preparePageForObservation(page, logs);

    logs.push({ timestamp: new Date().toISOString(), level: "info", message: `Navigating to ${options.url}` });
    await page.goto(options.url, { waitUntil: "domcontentloaded", timeout: options.timeoutMs });
    await waitForInitialLoad(page, options.timeoutMs);
    await ensureObserverInstalled(page);

    const captureState = async (label: string): Promise<PageState> => {
      const state = await capturePageState(page, options, label);
      if (state.screenshotPath) screenshots.push(state.screenshotPath);
      return state;
    };

    const initialState = await captureState("initial");
    const exploration = await explorePage(page, initialState, options, captureState, () => readRuntimeMutations(page), logs);
    const currentState = exploration.currentState.domHash === initialState.domHash ? await captureState("current") : exploration.currentState;
    const actionsAvailable = buildActionCandidates(currentState, 0);

    return {
      source: "playwright",
      url: options.url,
      analyzedAt: new Date().toISOString(),
      initialState,
      actionsAvailable,
      stateChanges: exploration.stateChanges,
      currentState,
      testCandidates: actionsAvailable.slice(0, 20),
      artifacts: { screenshots },
      logs
    };
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}

export async function watchWebPage(input: WatchOptions): Promise<MapResult> {
  const options = normalizeWatchOptions(input);
  const logs: MapLog[] = [];
  const screenshots: string[] = [];
  const outputPath = input.outputPath ? path.resolve(input.outputPath) : undefined;
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;

  try {
    browser = await chromium.launch({ headless: options.headless });
    context = await browser.newContext({
      viewport: options.viewport,
      ignoreHTTPSErrors: true
    });

    const baseOrigin = new URL(options.url).origin;
    const observedPages = new Set<Page>();
    const pendingPages: Page[] = [];
    const ignoredExternalUrls = new Set<string>();
    let activePage = await context.newPage();
    let stopRequested = false;

    context.on("page", (newPage) => {
      if (!observedPages.has(newPage)) {
        pendingPages.push(newPage);
      }
    });

    await preparePageForObservation(activePage, logs);
    observedPages.add(activePage);

    logs.push({ timestamp: new Date().toISOString(), level: "info", message: `Watching ${options.url}` });
    await activePage.goto(options.url, { waitUntil: "domcontentloaded", timeout: options.timeoutMs });
    await waitForInitialLoad(activePage, options.timeoutMs);
    await ensureObserverInstalled(activePage);

    const captureState = async (label: string): Promise<PageState> => {
      const state = await capturePageState(activePage, options, label);
      if (state.screenshotPath) screenshots.push(state.screenshotPath);
      return state;
    };

    const initialState = await captureState("watch-initial");
    let currentState = initialState;
    const stateChanges: StateChange[] = [];
    let result = buildResult(options.url, initialState, currentState, stateChanges, screenshots, logs);
    await emitWatchUpdate({
      kind: "initial",
      result,
      outputPath,
      options,
      onUpdate: input.onUpdate,
      logLine: `Initial mapping captured for ${currentState.url} (${currentState.elements.length} elements)`
    });

    const startedAt = Date.now();
    let lastHeartbeatAt = Date.now();

    while (!activePage.isClosed()) {
      if (options.durationMs > 0 && Date.now() - startedAt >= options.durationMs) break;

      await activePage.waitForTimeout(options.pollIntervalMs);

      const pageSwitch = await adoptPendingPages({
        pendingPages,
        observedPages,
        baseOrigin,
        currentState,
        stateChanges,
        logs,
        options,
        preparePage: (candidate) => preparePageForObservation(candidate, logs),
        setActivePage: (candidate) => {
          activePage = candidate;
        },
        ignoredExternalUrls
      });

      if (pageSwitch.change) {
        result = buildResult(options.url, initialState, currentState, stateChanges, screenshots, logs);
        await emitWatchUpdate({
          kind: "change",
          result,
          change: pageSwitch.change,
          outputPath,
          options,
          onUpdate: input.onUpdate,
          logLine: describeWatchChange(pageSwitch.change, currentState.elements.length)
        });
        lastHeartbeatAt = Date.now();
      }

      if (pageSwitch.stopRequested) {
        stopRequested = true;
        break;
      }

      const activeUrl = activePage.url();
      const activeExternal = isExternalUrl(activeUrl, baseOrigin);
      if (activeExternal && options.externalNavigationPolicy !== "follow") {
        const externalChange = await recordExternalNavigation({
          currentState,
          targetPage: activePage,
          stateChanges,
          ignoredExternalUrls,
          trigger: "external_navigation_in_active_tab",
          policy: options.externalNavigationPolicy,
          logs
        });

        if (externalChange) {
          const returned = await returnFromExternalNavigation(activePage, currentState.url, options, logs);
          if (returned) {
            externalChange.types.push("returned_to_observed_site");
            externalChange.summary = `${externalChange.summary} Returned to the observed site.`;
          }
          result = buildResult(options.url, initialState, currentState, stateChanges, screenshots, logs);
          await emitWatchUpdate({
            kind: "change",
            result,
            change: externalChange,
            outputPath,
            options,
            onUpdate: input.onUpdate,
            logLine: describeWatchChange(externalChange, currentState.elements.length)
          });
          lastHeartbeatAt = Date.now();
        }

        if (options.externalNavigationPolicy === "stop") {
          stopRequested = true;
          break;
        }

        continue;
      }

      await ensureObserverInstalled(activePage);

      const mutations = await readRuntimeMutations(activePage);
      const nextState = await captureState(`watch-${stateChanges.length + 1}`);
      const changed = hasRelevantChange(currentState, nextState);

      if (changed) {
        const change = detectStateChange(currentState, nextState, "manual_interaction_or_page_update", mutations, stateChanges.length + 1);
        stateChanges.push(change);
        if (currentState.url !== nextState.url) {
          logs.push({
            timestamp: new Date().toISOString(),
            level: "info",
            message: `URL changed: ${currentState.url} -> ${nextState.url}`
          });
        }
        currentState = nextState;
        result = buildResult(options.url, initialState, currentState, stateChanges, screenshots, logs);
        await emitWatchUpdate({
          kind: "change",
          result,
          change,
          outputPath,
          options,
          onUpdate: input.onUpdate,
          logLine: describeWatchChange(change, currentState.elements.length)
        });
        lastHeartbeatAt = Date.now();
      } else if (Date.now() - lastHeartbeatAt >= 10000) {
        result = buildResult(options.url, initialState, currentState, stateChanges, screenshots, logs);
        await emitWatchUpdate({
          kind: "heartbeat",
          result,
          outputPath,
          options,
          onUpdate: input.onUpdate,
          logLine: `Still watching ${currentState.url} (${currentState.elements.length} elements)`
        });
        lastHeartbeatAt = Date.now();
      }
    }

    if (stopRequested) {
      logs.push({
        timestamp: new Date().toISOString(),
        level: "info",
        message: "Watch stopped by navigation policy."
      });
    }

    result = buildResult(options.url, initialState, currentState, stateChanges, screenshots, logs);
    await emitWatchUpdate({
      kind: "finished",
      result,
      outputPath,
      options,
      onUpdate: input.onUpdate,
      logLine: `Watch finished at ${currentState.url} (${currentState.elements.length} elements)`
    });
    return result;
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}

async function preparePageForObservation(page: Page, logs: MapLog[]): Promise<void> {
  attachPageLogging(page, logs);
  await installEvaluationCompatibilityShim(page);
  await installChangeObserver(page);
  page.on("popup", (popup) => {
    logs.push({
      timestamp: new Date().toISOString(),
      level: "info",
      message: `Popup opened: ${popup.url() || "about:blank"}`
    });
  });
}

async function adoptPendingPages(input: {
  pendingPages: Page[];
  observedPages: Set<Page>;
  baseOrigin: string;
  currentState: PageState;
  stateChanges: StateChange[];
  logs: MapLog[];
  options: NormalizedWatchOptions;
  preparePage: (page: Page) => Promise<void>;
  setActivePage: (page: Page) => void;
  ignoredExternalUrls: Set<string>;
}): Promise<{ change?: StateChange; stopRequested: boolean }> {
  while (input.pendingPages.length > 0) {
    const candidate = input.pendingPages.shift()!;
    if (candidate.isClosed() || input.observedPages.has(candidate)) continue;

    input.observedPages.add(candidate);
    await input.preparePage(candidate);
    await candidate.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => undefined);
    await waitForInitialLoad(candidate, input.options.timeoutMs);

    const candidateUrl = candidate.url();
    const external = isExternalUrl(candidateUrl, input.baseOrigin);
    if (external && input.options.externalNavigationPolicy !== "follow") {
      const change = await recordExternalNavigation({
        currentState: input.currentState,
        targetPage: candidate,
        stateChanges: input.stateChanges,
        ignoredExternalUrls: input.ignoredExternalUrls,
        trigger: "external_popup_or_tab",
        policy: input.options.externalNavigationPolicy,
        logs: input.logs
      });
      if (input.options.externalNavigationPolicy === "ignore") {
        await candidate.close().catch(() => undefined);
        input.logs.push({
          timestamp: new Date().toISOString(),
          level: "info",
          message: `Closed ignored external tab: ${candidateUrl}`
        });
      }
      return { change, stopRequested: input.options.externalNavigationPolicy === "stop" };
    }

    input.setActivePage(candidate);
    input.logs.push({
      timestamp: new Date().toISOString(),
      level: "info",
      message: external ? `Following external tab by policy: ${candidateUrl}` : `Watching newly opened same-origin tab: ${candidateUrl}`
    });
    return { stopRequested: false };
  }

  return { stopRequested: false };
}

async function returnFromExternalNavigation(
  page: Page,
  fallbackUrl: string,
  options: NormalizedWatchOptions,
  logs: MapLog[]
): Promise<boolean> {
  try {
    const response = await page.goBack({ waitUntil: "domcontentloaded", timeout: Math.min(options.timeoutMs, 5000) }).catch(() => null);
    await waitForInitialLoad(page, options.timeoutMs);
    if (response || page.url() === fallbackUrl || !isExternalUrl(page.url(), new URL(fallbackUrl).origin)) {
      logs.push({
        timestamp: new Date().toISOString(),
        level: "info",
        message: `Returned from external navigation to ${page.url()}`
      });
      return true;
    }
  } catch {
    // Fall through to direct navigation fallback.
  }

  try {
    await page.goto(fallbackUrl, { waitUntil: "domcontentloaded", timeout: Math.min(options.timeoutMs, 8000) });
    await waitForInitialLoad(page, options.timeoutMs);
    logs.push({
      timestamp: new Date().toISOString(),
      level: "info",
      message: `Returned to observed URL by fallback navigation: ${fallbackUrl}`
    });
    return true;
  } catch (error) {
    logs.push({
      timestamp: new Date().toISOString(),
      level: "warn",
      message: `Could not return to observed URL after external navigation: ${fallbackUrl}`,
      details: error instanceof Error ? error.message : String(error)
    });
    return false;
  }
}

async function recordExternalNavigation(input: {
  currentState: PageState;
  targetPage: Page;
  stateChanges: StateChange[];
  ignoredExternalUrls: Set<string>;
  trigger: string;
  policy: NormalizedWatchOptions["externalNavigationPolicy"];
  logs: MapLog[];
}): Promise<StateChange | undefined> {
  const externalUrl = input.targetPage.url();
  if (input.ignoredExternalUrls.has(externalUrl)) return undefined;
  input.ignoredExternalUrls.add(externalUrl);

  const title = await input.targetPage.title().catch(() => "");
  const action = input.policy === "stop" ? "stopped" : "ignored";
  input.logs.push({
    timestamp: new Date().toISOString(),
    level: "warn",
    message: `External navigation ${action}: ${externalUrl}`,
    details: { policy: input.policy }
  });

  const change: StateChange = {
    id: `change_${(input.stateChanges.length + 1).toString().padStart(3, "0")}`,
    timestamp: new Date().toISOString(),
    trigger: input.trigger,
    beforeUrl: input.currentState.url,
    afterUrl: externalUrl,
    beforeTitle: input.currentState.title,
    afterTitle: title,
    beforeHash: input.currentState.domHash,
    afterHash: input.currentState.domHash,
    types: ["external_navigation_detected", input.policy === "stop" ? "watch_stopped" : "external_navigation_ignored"],
    summary: `External navigation detected and ${action} by policy.`,
    elementsAdded: 0,
    elementsRemoved: 0,
    mutationsObserved: 0
  };
  input.stateChanges.push(change);
  return change;
}

function isExternalUrl(url: string, baseOrigin: string): boolean {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    return parsed.origin !== baseOrigin;
  } catch {
    return false;
  }
}

function buildResult(
  url: string,
  initialState: PageState,
  currentState: PageState,
  stateChanges: MapResult["stateChanges"],
  screenshots: string[],
  logs: MapLog[]
): MapResult {
  const actionsAvailable = buildActionCandidates(currentState, 0);
  return {
    source: "playwright",
    url,
    analyzedAt: new Date().toISOString(),
    initialState,
    actionsAvailable,
    stateChanges,
    currentState,
    testCandidates: actionsAvailable.slice(0, 20),
    artifacts: { screenshots },
    logs
  };
}

async function persistWatchResult(result: MapResult, outputPath?: string): Promise<void> {
  if (!outputPath) return;
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, JSON.stringify(result, null, 2), "utf8");
}

async function emitWatchUpdate(input: {
  kind: "initial" | "change" | "heartbeat" | "finished";
  result: MapResult;
  options: NormalizedWatchOptions;
  outputPath?: string;
  change?: StateChange;
  logLine: string;
  onUpdate?: WatchOptions["onUpdate"];
}): Promise<void> {
  await persistWatchResult(input.result, input.outputPath);
  if (input.options.writePageMaps && input.options.pageMapDir) {
    await persistPageMap(input.result, input.options.pageMapDir);
  }
  const persistedLogLine = `[${new Date().toISOString()}] ${input.logLine}`;
  if (input.options.logPath) {
    await appendWatchLog(input.options.logPath, persistedLogLine);
  }
  await input.onUpdate?.({
    kind: input.kind,
    result: input.result,
    change: input.change,
    outputPath: input.outputPath,
    logLine: persistedLogLine
  });
}

async function appendWatchLog(logPath: string, line: string): Promise<void> {
  await fs.mkdir(path.dirname(logPath), { recursive: true });
  await fs.appendFile(logPath, `${line}\n`, "utf8");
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

function defaultLogPath(outputPath?: string): string {
  if (!outputPath) return path.resolve("artifacts", "live-map.log");
  const resolved = path.resolve(outputPath);
  return path.join(path.dirname(resolved), `${path.basename(resolved, path.extname(resolved))}.log`);
}

function defaultPageMapDir(outputPath?: string): string {
  if (!outputPath) return path.resolve("artifacts", "pages");
  return path.join(path.dirname(path.resolve(outputPath)), "pages");
}

function describeWatchChange(change: StateChange, elementCount: number): string {
  const urlPart = change.beforeUrl !== change.afterUrl ? ` URL: ${change.beforeUrl} -> ${change.afterUrl}.` : "";
  return `${change.summary}${urlPart} (${elementCount} elements)`;
}

async function installEvaluationCompatibilityShim(page: Page): Promise<void> {
  const shim = "globalThis.__name = globalThis.__name || ((target) => target);";
  await page.addInitScript({ content: shim });
  await page.evaluate(shim).catch(() => undefined);
}

async function capturePageState(page: Page, options: NormalizedMapperOptions, label: string): Promise<PageState> {
  const elements = await extractElements(page);
  const ariaSnapshot = await getAriaSnapshot(page);
  const mutationCount = await getMutationCount(page);
  const partialState = {
    url: page.url(),
    title: await page.title().catch(() => ""),
    ariaSnapshot,
    elements
  };
  const screenshotPath = options.screenshots ? await captureScreenshot(page, options.artifactDir, label) : undefined;

  return {
    source: "playwright",
    capturedAt: new Date().toISOString(),
    url: partialState.url,
    title: partialState.title,
    domHash: createStateHash(partialState),
    ariaSnapshot,
    mutationCount,
    elements,
    screenshotPath
  };
}

async function captureScreenshot(page: Page, artifactDir: string, label: string): Promise<string> {
  const screenshotDir = path.join(artifactDir, "screenshots");
  await fs.mkdir(screenshotDir, { recursive: true });
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, "_");
  const filePath = path.join(screenshotDir, `${Date.now()}-${safeLabel}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
}

async function getAriaSnapshot(page: Page): Promise<string | undefined> {
  try {
    const locator = page.locator("body") as unknown as {
      ariaSnapshot?: (options?: { boxes?: boolean }) => Promise<string>;
    };
    if (!locator.ariaSnapshot) return undefined;
    return await locator.ariaSnapshot({ boxes: true });
  } catch {
    return undefined;
  }
}

async function installChangeObserver(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type StoredMutation = {
      index: number;
      timestamp: string;
      type: string;
      target: string;
      added: number;
      removed: number;
      attributeName?: string;
    };

    const install = () => {
      const win = window as typeof window & {
        __mcpMapMutations?: StoredMutation[];
        __mcpMapObserverInstalled?: boolean;
      };
      if (win.__mcpMapObserverInstalled || !document.documentElement) return;
      win.__mcpMapMutations = [];
      let index = 0;

      const describeTarget = (target: EventTarget | null): string => {
        if (!(target instanceof Element)) return "unknown";
        const id = target.id ? `#${target.id}` : "";
        const role = target.getAttribute("role") ? `[role=${target.getAttribute("role")}]` : "";
        return `${target.tagName.toLowerCase()}${id}${role}`;
      };

      const observer = new MutationObserver((records) => {
        for (const record of records) {
          win.__mcpMapMutations!.push({
            index: index++,
            timestamp: new Date().toISOString(),
            type: record.type,
            target: describeTarget(record.target),
            added: record.addedNodes.length,
            removed: record.removedNodes.length,
            attributeName: record.attributeName ?? undefined
          });
        }
        if (win.__mcpMapMutations!.length > 1000) {
          win.__mcpMapMutations = win.__mcpMapMutations!.slice(-1000);
        }
      });

      observer.observe(document.documentElement, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true
      });

      const emitRouteMutation = (type: string) => {
        win.__mcpMapMutations!.push({
          index: index++,
          timestamp: new Date().toISOString(),
          type,
          target: "window.location",
          added: 0,
          removed: 0
        });
      };

      const originalPushState = history.pushState;
      history.pushState = function pushState(...args) {
        const result = originalPushState.apply(this, args);
        emitRouteMutation("history.pushState");
        return result;
      };

      const originalReplaceState = history.replaceState;
      history.replaceState = function replaceState(...args) {
        const result = originalReplaceState.apply(this, args);
        emitRouteMutation("history.replaceState");
        return result;
      };

      window.addEventListener("popstate", () => emitRouteMutation("popstate"));
      win.__mcpMapObserverInstalled = true;
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", install, { once: true });
    } else {
      install();
    }
  });

  await page
    .evaluate(() => {
      type StoredMutation = {
        index: number;
        timestamp: string;
        type: string;
        target: string;
        added: number;
        removed: number;
        attributeName?: string;
      };

      const win = window as typeof window & {
        __mcpMapMutations?: StoredMutation[];
        __mcpMapObserverInstalled?: boolean;
      };

      if (win.__mcpMapObserverInstalled || !document.documentElement) return;
      win.__mcpMapMutations = [];
      let index = 0;

      const describeTarget = (target: EventTarget | null): string => {
        if (!(target instanceof Element)) return "unknown";
        const id = target.id ? `#${target.id}` : "";
        const role = target.getAttribute("role") ? `[role=${target.getAttribute("role")}]` : "";
        return `${target.tagName.toLowerCase()}${id}${role}`;
      };

      const observer = new MutationObserver((records) => {
        for (const record of records) {
          win.__mcpMapMutations!.push({
            index: index++,
            timestamp: new Date().toISOString(),
            type: record.type,
            target: describeTarget(record.target),
            added: record.addedNodes.length,
            removed: record.removedNodes.length,
            attributeName: record.attributeName ?? undefined
          });
        }
        if (win.__mcpMapMutations!.length > 1000) {
          win.__mcpMapMutations = win.__mcpMapMutations!.slice(-1000);
        }
      });

      observer.observe(document.documentElement, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true
      });

      win.__mcpMapObserverInstalled = true;
    })
    .catch(() => undefined);
}

async function ensureObserverInstalled(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (!(window as Window & { __mcpMapObserverInstalled?: boolean }).__mcpMapObserverInstalled) {
      document.dispatchEvent(new Event("DOMContentLoaded"));
    }
  }).catch(() => undefined);
}

async function readRuntimeMutations(page: Page): Promise<RuntimeMutation[]> {
  return page
    .evaluate<RuntimeMutation[]>(() => {
      const win = window as typeof window & { __mcpMapMutations?: RuntimeMutation[] };
      const mutations = win.__mcpMapMutations ?? [];
      win.__mcpMapMutations = [];
      return mutations;
    })
    .catch(() => []);
}

async function getMutationCount(page: Page): Promise<number> {
  return page
    .evaluate<number>(() => {
      const win = window as typeof window & { __mcpMapMutations?: unknown[] };
      return win.__mcpMapMutations?.length ?? 0;
    })
    .catch(() => 0);
}

async function waitForInitialLoad(page: Page, timeoutMs: number): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: Math.min(timeoutMs, 8000) }).catch(() => undefined);
  await page.waitForTimeout(500);
}

function attachPageLogging(page: Page, logs: MapLog[]): void {
  page.on("console", (message) => {
    if (!["error", "warning"].includes(message.type())) return;
    logs.push({
      timestamp: new Date().toISOString(),
      level: message.type() === "error" ? "error" : "warn",
      message: `Browser console ${message.type()}: ${message.text()}`
    });
  });

  page.on("pageerror", (error) => {
    logs.push({
      timestamp: new Date().toISOString(),
      level: "error",
      message: "Page error",
      details: error.message
    });
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
