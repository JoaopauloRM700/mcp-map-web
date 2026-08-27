import fs from "node:fs/promises";
import path from "node:path";
import { createStateHash, detectStateChange, hasRelevantChange } from "../core/change-detector.js";
import { createGraphSession, type GraphSession } from "../core/graph-session.js";
import { buildActionCandidates } from "../core/safety.js";
import { buildElementId, buildPlaywrightSelector, hashString } from "../core/selectors.js";
import type { MapLog, MapResult, MappedElement, PageState, RuntimeInteraction, RuntimeMutation, StateChange } from "../core/types.js";

type RawElement = Omit<MappedElement, "elementId" | "suggestedPlaywrightSelector">;

export interface CdpWatchOptions {
  host?: string;
  port?: number;
  url?: string;
  outputPath?: string;
  logPath?: string;
  pageMapDir?: string;
  writePageMaps?: boolean;
  captureInputValues?: boolean;
  pollIntervalMs?: number;
  durationMs?: number;
  onUpdate?: (update: CdpWatchUpdate) => void | Promise<void>;
}

export interface CdpWatchUpdate {
  kind: "initial" | "change" | "heartbeat" | "finished";
  result: MapResult;
  change?: StateChange;
  logLine: string;
}

interface NormalizedCdpWatchOptions {
  host: string;
  port: number;
  url?: string;
  outputPath: string;
  logPath: string;
  pageMapDir: string;
  writePageMaps: boolean;
  captureInputValues: boolean;
  pollIntervalMs: number;
  durationMs: number;
}

interface CdpTarget {
  id: string;
  type: string;
  url: string;
  title: string;
  webSocketDebuggerUrl?: string;
}

interface BrowserCapture {
  url: string;
  title: string;
  mutationCount: number;
  mutations: RuntimeMutation[];
  interactions: RuntimeInteraction[];
  ariaSnapshot?: string;
  elements: RawElement[];
}

export async function watchChromiumCdp(input: CdpWatchOptions): Promise<MapResult> {
  const options = normalizeOptions(input);
  const logs: MapLog[] = [];
  const stateChanges: StateChange[] = [];
  const target = await findTarget(options);
  const session = await CdpSession.connect(target.webSocketDebuggerUrl!);

  try {
    await session.send("Runtime.enable");
    await session.send("Page.enable");

    const initialState = await capturePageState(session, 0, options.captureInputValues);
    const graphSession = createCdpGraphSession(initialState);
    let currentState = initialState;
    let result = buildCdpGraphResult(initialState.url, initialState, currentState, stateChanges, logs, graphSession);
    await appendLog(options.logPath, logs, "info", `Initial CDP snapshot captured for ${initialState.url} (${initialState.elements.length} elements)`);
    await emitUpdate({
      kind: "initial",
      result,
      outputPath: options.outputPath,
      pageMapDir: options.pageMapDir,
      writePageMaps: options.writePageMaps,
      logPath: options.logPath,
      onUpdate: input.onUpdate,
      logLine: `Initial CDP snapshot captured for ${initialState.url} (${initialState.elements.length} elements)`
    });

    const startedAt = Date.now();
    let lastHeartbeatAt = Date.now();
    let sequence = 1;

    while (options.durationMs === 0 || Date.now() - startedAt < options.durationMs) {
      await sleep(options.pollIntervalMs);

      let nextState: PageState;
      try {
        nextState = await capturePageState(session, sequence++, options.captureInputValues);
      } catch (error) {
        await appendLog(options.logPath, logs, "warn", "CDP snapshot failed; retrying.", error instanceof Error ? error.message : String(error));
        continue;
      }

      const observedInteractions = nextState.runtimeInteractions ?? [];
      for (const interaction of observedInteractions) {
        graphSession.recordEvent({
          trigger: `event:${interaction.type}`,
          origin: "manual",
          eventType: interaction.type,
          metadata: { target: interaction.target, ...(interaction.details ?? {}) },
          createdAt: interaction.timestamp
        });
      }
      const latestInteraction = observedInteractions.at(-1);
      const latestInteractionIsDecision = latestInteraction ? isDecisionEventType(latestInteraction.type) : false;

      if (hasRelevantChange(currentState, nextState)) {
        const trigger = latestInteraction ? `event:${latestInteraction.type}` : "cdp_poll";
        const change = detectStateChange(currentState, nextState, trigger, nextState.runtimeMutations ?? [], stateChanges.length + 1);
        stateChanges.push(change);
        graphSession.observe(nextState, {
          trigger,
          origin: latestInteractionIsDecision ? "manual" : "passive",
          eventType: latestInteraction?.type,
          metadata: {
            stateChangeId: change.id,
            previousMutationCount: currentState.mutationCount,
            mutationCount: nextState.mutationCount,
            observedEvents: observedInteractions.map((interaction) => interaction.type)
          }
        });
        const elementDelta = nextState.elements.length - currentState.elements.length;
        const logLine = formatChangeLine(change, nextState.elements.length, elementDelta);
        currentState = nextState;
        result = buildCdpGraphResult(initialState.url, initialState, currentState, stateChanges, logs, graphSession);
        await appendLog(options.logPath, logs, "info", logLine);
        await emitUpdate({
          kind: "change",
          result,
          change,
          outputPath: options.outputPath,
          pageMapDir: options.pageMapDir,
          writePageMaps: options.writePageMaps,
          logPath: options.logPath,
          onUpdate: input.onUpdate,
          logLine
        });
        lastHeartbeatAt = Date.now();
      } else {
        currentState = nextState;
        result = buildCdpGraphResult(initialState.url, initialState, currentState, stateChanges, logs, graphSession);
        await persistResult(result, options.outputPath, options.pageMapDir, options.writePageMaps);
        if (Date.now() - lastHeartbeatAt >= 10000) {
          const logLine = `Still watching ${currentState.url} (${currentState.elements.length} elements)`;
          await emitUpdate({
            kind: "heartbeat",
            result,
            outputPath: options.outputPath,
            pageMapDir: options.pageMapDir,
            writePageMaps: options.writePageMaps,
            logPath: options.logPath,
            onUpdate: input.onUpdate,
            logLine
          });
          lastHeartbeatAt = Date.now();
        }
      }
    }

    result = buildCdpGraphResult(initialState.url, initialState, currentState, stateChanges, logs, graphSession);
    await emitUpdate({
      kind: "finished",
      result,
      outputPath: options.outputPath,
      pageMapDir: options.pageMapDir,
      writePageMaps: options.writePageMaps,
      logPath: options.logPath,
      onUpdate: input.onUpdate,
      logLine: `CDP watch finished at ${currentState.url} (${currentState.elements.length} elements)`
    });
    return result;
  } finally {
    session.close();
  }
}

async function findTarget(options: NormalizedCdpWatchOptions): Promise<CdpTarget> {
  const response = await fetch(`http://${options.host}:${options.port}/json/list`);
  if (!response.ok) {
    throw new Error(`Could not list Chromium CDP targets. HTTP ${response.status}`);
  }

  const targets = ((await response.json()) as CdpTarget[]).filter((target) => target.type === "page" && target.webSocketDebuggerUrl);
  if (targets.length === 0) {
    throw new Error("No debuggable page target found. Open Chromium with observer:chromium first.");
  }

  if (options.url) {
    const requested = new URL(options.url);
    const byExactUrl = targets.find((target) => target.url === options.url);
    if (byExactUrl) return byExactUrl;
    const byOrigin = targets.find((target) => {
      try {
        const parsed = new URL(target.url);
        return parsed.origin === requested.origin;
      } catch {
        return false;
      }
    });
    if (byOrigin) return byOrigin;
  }

  return targets.find((target) => /^https?:\/\//.test(target.url)) ?? targets[0];
}

async function capturePageState(session: CdpSession, sequence: number, captureInputValues: boolean): Promise<PageState> {
  await installObserver(session, captureInputValues);
  const capture = await evaluateJson<BrowserCapture>(session, browserCaptureExpression());
  const elements = capture.elements.map((raw, index) => {
    const element: MappedElement = {
      ...raw,
      elementId: buildElementId(raw, index),
      suggestedPlaywrightSelector: undefined
    };
    element.suggestedPlaywrightSelector = buildPlaywrightSelector(element);
    return element;
  });
  const partial = {
    url: capture.url,
    title: capture.title,
    ariaSnapshot: capture.ariaSnapshot,
    elements
  };

  return {
    source: "chromium-cdp",
    sequence,
    capturedAt: new Date().toISOString(),
    url: capture.url,
    title: capture.title,
    domHash: createStateHash(partial),
    ariaSnapshot: capture.ariaSnapshot,
    mutationCount: capture.mutationCount,
    runtimeMutations: capture.mutations,
    runtimeInteractions: capture.interactions,
    elements
  };
}

async function installObserver(session: CdpSession, captureInputValues: boolean): Promise<void> {
  await session.send("Runtime.evaluate", {
    expression: `(() => {
      const win = window;
      if (win.__mcpMapCdpObserverInstalled || !document.documentElement) return true;
      win.__mcpMapCdpMutations = [];
      win.__mcpMapCdpMutationCount = 0;
      win.__mcpMapCdpInteractions = [];
      let index = 0;
      let interactionSequence = 1;
      const shouldCaptureInputValues = ${JSON.stringify(captureInputValues)};
      const describeTarget = (target) => {
        if (!(target instanceof Element)) return "unknown";
        const id = target.id ? "#" + target.id : "";
        const role = target.getAttribute("role") ? "[role=" + target.getAttribute("role") + "]" : "";
        return target.tagName.toLowerCase() + id + role;
      };
      const pushMutation = (mutation) => {
        win.__mcpMapCdpMutations.push(mutation);
        win.__mcpMapCdpMutationCount += 1;
        if (win.__mcpMapCdpMutations.length > 1000) {
          win.__mcpMapCdpMutations = win.__mcpMapCdpMutations.slice(-1000);
        }
      };
      const describeInteractionTarget = (target) => {
        if (!(target instanceof Element)) return { target: "unknown" };
        const normalizeEventText = (value) => (value || "").replace(/\s+/g, " ").trim().slice(0, 300);
        const tag = target.tagName.toLowerCase();
        const id = target.id ? "#" + target.id : "";
        const role = target.getAttribute("role") ? "[role=" + target.getAttribute("role") + "]" : "";
        const details = {
          target: tag + id + role,
          tag,
          role: target.getAttribute("role") || undefined,
          id: target.id || undefined,
          type: target.getAttribute("type") || undefined,
          label: normalizeEventText(target.getAttribute("aria-label") || target.textContent)
        };
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
          details.valueLength = target.value.length;
          if (target instanceof HTMLInputElement && ["checkbox", "radio"].includes(target.type)) details.checked = target.checked;
        }
        if (target instanceof HTMLSelectElement) {
          details.valueLength = target.value.length;
          details.selectedText = normalizeEventText(target.selectedOptions[0]?.textContent);
        }
        return details;
      };
      const interactionArea = (target) => {
        const rect = target.getBoundingClientRect();
        return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
      };
      const interactionCoordinates = (event) => {
        if (!(event instanceof MouseEvent)) return undefined;
        return { clientX: event.clientX, clientY: event.clientY, pageX: event.pageX, pageY: event.pageY, screenX: event.screenX, screenY: event.screenY };
      };
      const modifiers = (event) => ({ altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey });
      const buttonName = (button) => button === 0 ? "left" : button === 1 ? "middle" : button === 2 ? "right" : button === 3 ? "back" : button === 4 ? "forward" : "none";
      const clickDetails = (event, target) => {
        if (!(event instanceof MouseEvent) || !["click", "dblclick", "contextmenu"].includes(event.type)) return undefined;
        return { button: buttonName(event.button), buttons: event.buttons, clickCount: event.detail || (event.type === "dblclick" ? 2 : 1), eventDetail: event.detail, coordinates: interactionCoordinates(event), targetArea: target ? interactionArea(target) : undefined, modifiers: modifiers(event) };
      };
      const pointerDetails = (event) => {
        if (!(event instanceof PointerEvent) || !["pointerdown", "pointerup"].includes(event.type)) return undefined;
        return { pointerId: event.pointerId, pointerType: event.pointerType, pressure: event.pressure, button: buttonName(event.button), buttons: event.buttons, coordinates: interactionCoordinates(event), modifiers: modifiers(event) };
      };
      const isSensitiveElement = (target) => {
        const values = [target.getAttribute("type"), target.getAttribute("name"), target.getAttribute("id"), target.getAttribute("autocomplete"), target.getAttribute("aria-label"), target.getAttribute("placeholder")].filter(Boolean).join(" ").toLowerCase();
        return /password|passwd|secret|token|cpf|ssn|card|credit|cvv|cvc|email|e-mail|mail|phone|telefone/.test(values);
      };
      const controlValue = (target) => {
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return target.value;
        if (target instanceof HTMLElement && target.isContentEditable) return target.innerText;
        return undefined;
      };
      const inputDetails = (event, target) => {
        if (!target || !["beforeinput", "input", "change"].includes(event.type)) return undefined;
        const value = controlValue(target);
        if (value === undefined) return undefined;
        const sensitive = isSensitiveElement(target);
        const valueCapture = sensitive ? "masked" : shouldCaptureInputValues ? "captured" : "omitted";
        return { inputType: event instanceof InputEvent ? event.inputType : undefined, data: event instanceof InputEvent && !sensitive ? event.data || undefined : undefined, value: valueCapture === "captured" ? value : undefined, valueLength: value.length, valueCapture, fieldType: target.getAttribute("type") || target.tagName.toLowerCase(), checked: target instanceof HTMLInputElement && ["checkbox", "radio"].includes(target.type) ? target.checked : undefined, selectedText: target instanceof HTMLSelectElement ? target.selectedOptions[0]?.textContent?.trim() : undefined };
      };
      const keyboardDetails = (event, target) => {
        if (!(event instanceof KeyboardEvent) || !["keydown", "keyup"].includes(event.type)) return undefined;
        const sensitive = target ? isSensitiveElement(target) : false;
        return { key: sensitive ? "[MASKED]" : event.key, code: event.code, repeat: event.repeat, keyCapture: sensitive ? "masked" : "captured", modifiers: modifiers(event) };
      };
      const pushInteraction = (type, event) => {
        const rawTarget = event.target;
        const target = rawTarget instanceof Element
          ? rawTarget.closest("a,button,input,textarea,select,summary,[role]") || rawTarget
          : rawTarget;
        const details = {
          ...describeInteractionTarget(target),
          targetArea: target instanceof Element ? interactionArea(target) : undefined,
          coordinates: interactionCoordinates(event),
          click: clickDetails(event, target),
          pointer: pointerDetails(event),
          input: inputDetails(event, target),
          keyboard: keyboardDetails(event, target),
          eventSequence: interactionSequence
        };
        win.__mcpMapCdpInteractions.push({
          sequence: interactionSequence++,
          timestamp: new Date().toISOString(),
          type,
          target: details.target || "unknown",
          details
        });
        if (win.__mcpMapCdpInteractions.length > 500) {
          win.__mcpMapCdpInteractions = win.__mcpMapCdpInteractions.slice(-500);
        }
      };
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          pushMutation({
            index: index++,
            timestamp: new Date().toISOString(),
            type: record.type,
            target: describeTarget(record.target),
            added: record.addedNodes.length,
            removed: record.removedNodes.length,
            attributeName: record.attributeName || undefined
          });
        }
      });
      observer.observe(document.documentElement, { attributes: true, childList: true, characterData: true, subtree: true });
      for (const eventType of ["pointerdown", "pointerup", "click", "dblclick", "contextmenu", "focusin", "focusout", "beforeinput", "input", "change", "submit", "keydown", "keyup"]) {
        document.addEventListener(eventType, (event) => pushInteraction(eventType, event), true);
      }
      const emitRoute = (type, before) => pushMutation({
        index: index++,
        timestamp: new Date().toISOString(),
        type,
        target: "window.location",
        added: 0,
        removed: 0,
        attributeName: before ? before + " -> " + window.location.href : undefined
      });
      const originalPushState = history.pushState;
      history.pushState = function pushState(...args) {
        const before = window.location.href;
        const result = originalPushState.apply(this, args);
        emitRoute("history.pushState", before);
        return result;
      };
      const originalReplaceState = history.replaceState;
      history.replaceState = function replaceState(...args) {
        const before = window.location.href;
        const result = originalReplaceState.apply(this, args);
        emitRoute("history.replaceState", before);
        return result;
      };
      window.addEventListener("popstate", () => emitRoute("popstate"));
      window.addEventListener("hashchange", () => emitRoute("hashchange"));
      win.__mcpMapCdpObserverInstalled = true;
      return true;
    })()`,
    returnByValue: true
  });
}

async function evaluateJson<T>(session: CdpSession, expression: string): Promise<T> {
  const response = await session.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.text ?? "Runtime.evaluate failed.");
  }
  return response.result.value as T;
}

function browserCaptureExpression(): string {
  return `(() => {
    const candidateSelector = [
      "a[href]", "button", "input", "textarea", "select", "summary", "label", "details", "dialog",
      "[role]", "[aria-label]", "[aria-labelledby]", "[aria-expanded]", "[tabindex]",
      "[contenteditable='true']", "[data-testid]", "[data-test]", "[data-qa]",
      "h1", "h2", "h3", "h4", "h5", "h6"
    ].join(",");
    const cssEscape = (value) => globalThis.CSS && CSS.escape ? CSS.escape(value) : value.replace(/[^a-zA-Z0-9_-]/g, "\\\\$&");
    const normalizeText = (value) => (value || "").replace(/\\s+/g, " ").trim().slice(0, 300);
    const isVisible = (element) => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0" && rect.bottom >= 0 && rect.right >= 0 && rect.top <= window.innerHeight && rect.left <= window.innerWidth;
    };
    const inferRole = (element) => {
      const explicit = element.getAttribute("role");
      if (explicit) return explicit;
      const tag = element.tagName.toLowerCase();
      const type = (element.getAttribute("type") || "").toLowerCase();
      if (tag === "button") return "button";
      if (tag === "a" && element.hasAttribute("href")) return "link";
      if (tag === "select") return "combobox";
      if (tag === "textarea") return "textbox";
      if (tag === "input") {
        if (type === "checkbox") return "checkbox";
        if (type === "radio") return "radio";
        if (type === "range") return "slider";
        if (["button", "submit", "reset"].includes(type)) return "button";
        return "textbox";
      }
      if (/^h[1-6]$/.test(tag)) return "heading";
      if (tag === "dialog") return "dialog";
      if (tag === "summary") return "button";
      return undefined;
    };
    const getReferencedText = (ids) => ids ? normalizeText(ids.split(/\\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ")) : undefined;
    const getLabelText = (element) => {
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
        const direct = Array.from(element.labels || []).map((label) => normalizeText(label.innerText || label.textContent)).find(Boolean);
        if (direct) return direct;
      }
      const id = element.getAttribute("id");
      if (id) {
        const label = document.querySelector('label[for="' + cssEscape(id) + '"]');
        const labelText = normalizeText(label?.textContent);
        if (labelText) return labelText;
      }
      return undefined;
    };
    const getAccessibleName = (element) => {
      const ariaLabel = normalizeText(element.getAttribute("aria-label"));
      if (ariaLabel) return ariaLabel;
      const labelledBy = getReferencedText(element.getAttribute("aria-labelledby"));
      if (labelledBy) return labelledBy;
      const label = getLabelText(element);
      if (label) return label;
      for (const attr of ["alt", "title", "placeholder"]) {
        const value = normalizeText(element.getAttribute(attr));
        if (value) return value;
      }
      const text = normalizeText(element.textContent);
      return text || undefined;
    };
    const isClickable = (element) => {
      const tag = element.tagName.toLowerCase();
      const role = inferRole(element);
      const style = window.getComputedStyle(element);
      const tabindex = element.getAttribute("tabindex");
      return ["button", "a", "summary", "details"].includes(tag) || ["button", "link", "menuitem", "tab", "option", "checkbox", "radio", "switch"].includes(role || "") || element.hasAttribute("onclick") || style.cursor === "pointer" || (tabindex !== null && Number(tabindex) >= 0);
    };
    const isEditable = (element) => {
      const tag = element.tagName.toLowerCase();
      const type = (element.getAttribute("type") || "text").toLowerCase();
      if (element.getAttribute("contenteditable") === "true") return true;
      if (tag === "textarea" || tag === "select") return true;
      if (tag !== "input") return false;
      return !["button", "submit", "reset", "checkbox", "radio", "hidden", "image"].includes(type);
    };
    const isEnabled = (element) => !(element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true");
    const attrSelector = (name, value) => "[" + name + "=\\"" + value.replace(/"/g, '\\\\"') + "\\"]";
    const firstUniqueSelector = (element) => {
      const candidates = [];
      for (const attr of ["data-testid", "data-test", "data-qa"]) {
        const value = element.getAttribute(attr);
        if (value) candidates.push(attrSelector(attr, value));
      }
      const id = element.getAttribute("id");
      if (id) candidates.push("#" + cssEscape(id));
      const aria = element.getAttribute("aria-label");
      if (aria) candidates.push(element.tagName.toLowerCase() + attrSelector("aria-label", aria));
      for (const selector of candidates) {
        try {
          if (document.querySelectorAll(selector).length === 1) return selector;
        } catch {}
      }
      return undefined;
    };
    const structuralCssSelector = (element) => {
      const unique = firstUniqueSelector(element);
      if (unique) return unique;
      const parts = [];
      let current = element;
      while (current && current.nodeType === Node.ELEMENT_NODE && current !== document.body) {
        const tag = current.tagName.toLowerCase();
        const parent = current.parentElement;
        if (!parent) break;
        const sameTagSiblings = Array.from(parent.children).filter((child) => child.tagName === current.tagName);
        const index = sameTagSiblings.indexOf(current) + 1;
        parts.unshift(sameTagSiblings.length > 1 ? tag + ":nth-of-type(" + index + ")" : tag);
        current = parent;
      }
      return "body > " + parts.join(" > ");
    };
    const xpathFor = (element) => {
      const parts = [];
      let current = element;
      while (current && current.nodeType === Node.ELEMENT_NODE) {
        const tag = current.tagName.toLowerCase();
        if (current.id) {
          parts.unshift('*[@id="' + current.id.replace(/"/g, '\\\\"') + '"]');
          break;
        }
        const parent = current.parentElement;
        const siblings = parent ? Array.from(parent.children).filter((child) => child.tagName === current.tagName) : [];
        const index = siblings.indexOf(current) + 1;
        parts.unshift(tag + (siblings.length > 1 ? "[" + index + "]" : ""));
        current = parent;
      }
      return "/" + parts.join("/");
    };
    const contextFor = (element) => {
      const contexts = [
        ["modal", "dialog,[role='dialog'],[aria-modal='true'],.modal"],
        ["menu", "nav,[role='menu'],[role='menubar'],.menu"],
        ["form", "form"],
        ["table", "table,[role='table'],[role='grid']"],
        ["header", "header,[role='banner']"],
        ["sidebar", "aside,[role='complementary'],.sidebar"],
        ["tablist", "[role='tablist']"],
        ["card", "article,.card,[data-card]"],
        ["main", "main,[role='main']"],
        ["footer", "footer,[role='contentinfo']"]
      ];
      for (const [name, selector] of contexts) {
        if (element.closest(selector)) return name;
      }
      return undefined;
    };
    const attributesFor = (element) => {
      const names = ["href", "target", "name", "placeholder", "title", "alt", "data-testid", "data-test", "data-qa", "aria-expanded", "aria-selected", "aria-pressed", "aria-current", "aria-disabled"];
      const attributes = {};
      for (const name of names) {
        const value = element.getAttribute(name);
        if (value !== null) attributes[name] = value;
      }
      return attributes;
    };
    const stateFor = (element) => {
      const state = {};
      if (element instanceof HTMLInputElement) {
        if (["checkbox", "radio"].includes(element.type)) state.checked = element.checked;
        if (!["password", "hidden"].includes(element.type)) state.valueLength = element.value.length;
      }
      if (element instanceof HTMLSelectElement) {
        state.valueLength = element.value.length;
        state.selectedText = normalizeText(element.selectedOptions[0]?.textContent);
      }
      if (element.getAttribute("aria-selected") !== null) state.selected = element.getAttribute("aria-selected") === "true";
      if (element.getAttribute("aria-expanded") !== null) state.expanded = element.getAttribute("aria-expanded") === "true";
      if (element.getAttribute("aria-pressed") !== null) state.pressed = element.getAttribute("aria-pressed") === "true";
      if (element.getAttribute("aria-current") !== null) state.current = element.getAttribute("aria-current") || true;
      if (element.getAttribute("aria-disabled") !== null || element.hasAttribute("disabled")) state.disabled = !isEnabled(element);
      return state;
    };
    const candidates = Array.from(document.querySelectorAll(candidateSelector));
    const elements = candidates.filter((element) => isVisible(element) || isClickable(element) || isEditable(element)).slice(0, 500).map((element) => {
      const rect = element.getBoundingClientRect();
      const tag = element.tagName.toLowerCase();
      const text = normalizeText(element.innerText || element.textContent);
      return {
        tag,
        text,
        role: inferRole(element),
        accessibleName: getAccessibleName(element),
        ariaLabel: normalizeText(element.getAttribute("aria-label")) || undefined,
        id: element.getAttribute("id") || undefined,
        className: element.getAttribute("class") || undefined,
        type: element.getAttribute("type") || undefined,
        suggestedCssSelector: structuralCssSelector(element),
        xpath: xpathFor(element),
        position: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
        visible: isVisible(element),
        clickable: isClickable(element),
        editable: isEditable(element),
        enabled: isEnabled(element),
        state: stateFor(element),
        context: contextFor(element),
        attributes: attributesFor(element)
      };
    });
    const mutations = window.__mcpMapCdpMutations || [];
    window.__mcpMapCdpMutations = [];
    const interactions = window.__mcpMapCdpInteractions || [];
    window.__mcpMapCdpInteractions = [];
    const ariaSnapshot = elements.filter((element) => element.role || element.accessibleName || element.text).slice(0, 200).map((element) => (element.role || element.tag) + ": " + (element.accessibleName || element.text || element.ariaLabel || "")).join("\\n");
    return {
      url: window.location.href,
      title: document.title,
      mutationCount: window.__mcpMapCdpMutationCount || 0,
      mutations,
      interactions,
      ariaSnapshot,
      elements
    };
  })()`;
}

export function createCdpGraphSession(initialState: PageState): GraphSession {
  const sessionId = initialState.sessionId ?? `cdp_${initialState.capturedAt.replace(/[^0-9A-Za-z]+/g, "_").replace(/^_+|_+$/g, "")}`;
  return createGraphSession(sessionId, initialState, { frontierMode: "observation" });
}

export function buildCdpGraphResult(
  url: string,
  initialState: PageState,
  currentState: PageState,
  stateChanges: StateChange[],
  logs: MapLog[],
  graphSession: GraphSession
): MapResult {
  const actionsAvailable = buildActionCandidates(currentState, 0);
  return {
    source: "chromium-cdp",
    sessionId: graphSession.graph.sessionId,
    url,
    analyzedAt: new Date().toISOString(),
    initialState,
    actionsAvailable,
    stateChanges,
    currentState,
    testCandidates: actionsAvailable.slice(0, 20),
    explorationGraph: graphSession.graph,
    artifacts: { screenshots: [] },
    logs
  };
}

async function emitUpdate(input: {
  kind: CdpWatchUpdate["kind"];
  result: MapResult;
  outputPath: string;
  pageMapDir: string;
  writePageMaps: boolean;
  logPath: string;
  logLine: string;
  change?: StateChange;
  onUpdate?: CdpWatchOptions["onUpdate"];
}): Promise<void> {
  await persistResult(input.result, input.outputPath, input.pageMapDir, input.writePageMaps);
  await input.onUpdate?.({
    kind: input.kind,
    result: input.result,
    change: input.change,
    logLine: `[${new Date().toISOString()}] ${input.logLine}`
  });
}

async function appendLog(logPath: string, logs: MapLog[], level: MapLog["level"], message: string, details?: unknown): Promise<void> {
  const entry: MapLog = {
    timestamp: new Date().toISOString(),
    level,
    message,
    details
  };
  logs.push(entry);
  await fs.mkdir(path.dirname(logPath), { recursive: true });
  await fs.appendFile(logPath, `[${entry.timestamp}] ${level.toUpperCase()} ${message}\n`, "utf8");
}

async function persistResult(result: MapResult, outputPath: string, pageMapDir: string, writePageMaps: boolean): Promise<void> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, JSON.stringify(result, null, 2), "utf8");
  if (writePageMaps) {
    await persistPageMap(result, pageMapDir);
  }
}

async function persistPageMap(result: MapResult, pageMapDir: string): Promise<void> {
  await fs.mkdir(pageMapDir, { recursive: true });
  const filename = `${slugForUrl(result.currentState.url)}.json`;
  await fs.writeFile(path.join(pageMapDir, filename), JSON.stringify(result, null, 2), "utf8");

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

function formatChangeLine(change: StateChange, elementCount: number, elementDelta: number): string {
  const delta = elementDelta === 0 ? "0" : elementDelta > 0 ? `+${elementDelta}` : elementDelta.toString();
  const urlPart = change.beforeUrl !== change.afterUrl ? ` URL: ${change.beforeUrl} -> ${change.afterUrl}.` : "";
  return `${change.summary}${urlPart} (${elementCount} elements, delta ${delta})`;
}

function isDecisionEventType(eventType: string): boolean {
  return ["click", "dblclick", "contextmenu", "beforeinput", "input", "change", "submit", "keydown"].includes(eventType);
}

function slugForUrl(url: string): string {
  const parsed = new URL(url);
  const pathname = parsed.pathname.replace(/^\/$/, "root").replace(/^\/+|\/+$/g, "").replace(/\//g, "__") || "root";
  const queryHash = parsed.search || parsed.hash ? `__${hashString(`${parsed.search}${parsed.hash}`).slice(0, 8)}` : "";
  return `${parsed.hostname}${parsed.port ? `_${parsed.port}` : ""}__${pathname}${queryHash}`.replace(/[^a-zA-Z0-9_.-]+/g, "_");
}

function normalizeOptions(input: CdpWatchOptions): NormalizedCdpWatchOptions {
  const outputPath = path.resolve(input.outputPath ?? "artifacts/cdp-map.json");
  return {
    host: input.host ?? "127.0.0.1",
    port: clamp(input.port ?? 9222, 1, 65535),
    url: input.url,
    outputPath,
    logPath: path.resolve(input.logPath ?? path.join(path.dirname(outputPath), `${path.basename(outputPath, path.extname(outputPath))}.log`)),
    pageMapDir: path.resolve(input.pageMapDir ?? path.join(path.dirname(outputPath), "cdp-pages")),
    writePageMaps: input.writePageMaps ?? true,
    captureInputValues: input.captureInputValues ?? true,
    pollIntervalMs: clamp(input.pollIntervalMs ?? 500, 250, 60000),
    durationMs: clamp(input.durationMs ?? 0, 0, 24 * 60 * 60 * 1000)
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

class CdpSession {
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (value: any) => void; reject: (reason: unknown) => void }>();

  private constructor(private readonly socket: WebSocket) {
    this.socket.addEventListener("message", (event) => this.handleMessage(String(event.data)));
    this.socket.addEventListener("close", () => {
      for (const waiter of this.pending.values()) {
        waiter.reject(new Error("CDP socket closed."));
      }
      this.pending.clear();
    });
  }

  static async connect(url: string): Promise<CdpSession> {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("Could not connect to CDP WebSocket.")), { once: true });
    });
    return new CdpSession(socket);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.nextId++;
    const payload = JSON.stringify({ id, method, params });
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(payload);
    });
  }

  close(): void {
    this.socket.close();
  }

  private handleMessage(raw: string): void {
    const message = JSON.parse(raw) as { id?: number; result?: unknown; error?: { message?: string } };
    if (!message.id) return;
    const waiter = this.pending.get(message.id);
    if (!waiter) return;
    this.pending.delete(message.id);
    if (message.error) {
      waiter.reject(new Error(message.error.message ?? "CDP command failed."));
    } else {
      waiter.resolve(message.result);
    }
  }
}
