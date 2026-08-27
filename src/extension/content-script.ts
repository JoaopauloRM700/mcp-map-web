(() => {
  type ChromeLike = {
    runtime: {
      lastError?: { message?: string };
      getURL: (path: string) => string;
      sendMessage: (message: unknown, callback?: (response: unknown) => void) => void;
    };
  };

  type RuntimeMutation = {
    index: number;
    timestamp: string;
    type: string;
    target: string;
    added: number;
    removed: number;
    attributeName?: string;
  };

  type ElementState = {
    checked?: boolean;
    selected?: boolean;
    expanded?: boolean;
    pressed?: boolean;
    current?: string | boolean;
    disabled?: boolean;
    valueLength?: number;
    selectedText?: string;
  };

  type MappedElement = {
    elementId: string;
    tag: string;
    text: string;
    role?: string;
    accessibleName?: string;
    ariaLabel?: string;
    id?: string;
    className?: string;
    type?: string;
    suggestedCssSelector?: string;
    suggestedPlaywrightSelector?: string;
    xpath?: string;
    position?: { x: number; y: number; width: number; height: number };
    visible: boolean;
    clickable: boolean;
    editable: boolean;
    enabled: boolean;
    state: ElementState;
    context?: string;
    attributes: Record<string, string>;
  };

  type ConfigResponse = {
    ok?: boolean;
    enabled?: boolean;
    config?: {
      collectorUrl: string;
      allowedOrigins: string[];
      snapshotIntervalMs?: number;
      captureInputValues?: boolean;
    };
  };

  const chromeApi = (globalThis as unknown as { chrome: ChromeLike }).chrome;
  const SOURCE = "browser-extension-observer";
  const SESSION_ID = `extension_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const MAX_ELEMENTS = 500;
  const MAX_MUTATIONS = 1000;
  const SNAPSHOT_DEBOUNCE_MS = 250;

  let sequence = 0;
  let interactionSequence = 1;
  let mutationIndex = 0;
  let mutationCount = 0;
  let pendingSnapshot: number | undefined;
  let periodicSnapshot: number | undefined;
  let mutations: RuntimeMutation[] = [];
  let started = false;
  let intersectionObserver: IntersectionObserver | undefined;
  const observedForIntersection = new WeakSet<Element>();

  void initialize();

  async function initialize(): Promise<void> {
    const response = await sendRuntimeMessage<ConfigResponse>({ type: "observer:get-config", url: window.location.href });
    if (!response?.enabled) return;
    const snapshotIntervalMs = clamp(response.config?.snapshotIntervalMs ?? 500, 250, 60000);

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => start(snapshotIntervalMs, response.config?.captureInputValues ?? true), { once: true });
    } else {
      start(snapshotIntervalMs, response.config?.captureInputValues ?? true);
    }
  }

  function start(snapshotIntervalMs: number, captureInputValues: boolean): void {
    if (started || !document.documentElement) return;
    started = true;
    injectPageBridge();
    installMutationObserver();
    installInteractionListeners(captureInputValues);
    installRouteBridgeListener();
    scheduleSnapshot("initial");
    periodicSnapshot = window.setInterval(() => scheduleSnapshot("interval"), snapshotIntervalMs);
  }

  function injectPageBridge(): void {
    const script = document.createElement("script");
    script.src = chromeApi.runtime.getURL("page-bridge.js");
    script.async = false;
    (document.documentElement || document.head).appendChild(script);
    script.remove();
  }

  function installMutationObserver(): void {
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        mutations.push({
          index: mutationIndex++,
          timestamp: new Date().toISOString(),
          type: record.type,
          target: describeTarget(record.target),
          added: record.addedNodes.length,
          removed: record.removedNodes.length,
          attributeName: record.attributeName ?? undefined
        });
        mutationCount += 1;
      }

      if (mutations.length > MAX_MUTATIONS) {
        mutations = mutations.slice(-MAX_MUTATIONS);
      }

      scheduleSnapshot("dom_mutation");
    });

    observer.observe(document.documentElement, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true
    });
  }

  function installInteractionListeners(captureInputValues: boolean): void {
    for (const type of ["pointerdown", "pointerup", "click", "dblclick", "contextmenu", "focusin", "focusout", "beforeinput", "input", "change", "submit", "keydown", "keyup"]) {
      document.addEventListener(
        type,
        (event) => {
          const rawTarget = event.target instanceof Element ? event.target : undefined;
          const target = rawTarget?.closest("a,button,input,textarea,select,summary,[role]") || rawTarget;
          void sendEvent(type, target, interactionDetails(event, target, captureInputValues));
          scheduleSnapshot(`event:${type}`);
        },
        true
      );
    }
  }

  function installRouteBridgeListener(): void {
    window.addEventListener("message", (event) => {
      const data = event.data as { source?: string; event?: { type?: string; details?: Record<string, unknown> } };
      if (event.source !== window || data?.source !== "mcp-map-web-page-bridge") return;
      const type = data.event?.type ?? "route_event";
      void sendEvent(type, undefined, data.event?.details);
      scheduleSnapshot(type);
    });
  }

  function scheduleSnapshot(trigger: string): void {
    if (pendingSnapshot !== undefined) {
      window.clearTimeout(pendingSnapshot);
    }

    pendingSnapshot = window.setTimeout(() => {
      pendingSnapshot = undefined;
      void sendSnapshot(trigger);
    }, SNAPSHOT_DEBOUNCE_MS);
  }

  async function sendSnapshot(trigger: string): Promise<void> {
    const elements = extractElements();
    installIntersectionObserver(elements);
    const payload = {
      source: SOURCE,
      sessionId: SESSION_ID,
      sequence: sequence++,
      capturedAt: new Date().toISOString(),
      url: window.location.href,
      title: document.title,
      trigger,
      mutationCount,
      ariaSnapshot: approximateAriaSnapshot(elements),
      elements,
      mutations: drainMutations()
    };

    await sendRuntimeMessage({ type: "observer:snapshot", payload });
  }

  async function sendEvent(type: string, target?: Element, details?: Record<string, unknown>): Promise<void> {
    const eventSequence = typeof details?.eventSequence === "number" ? details.eventSequence : interactionSequence++;
    const payload = {
      source: SOURCE,
      sessionId: SESSION_ID,
      timestamp: new Date().toISOString(),
      url: window.location.href,
      type,
      sequence: eventSequence,
      target: target ? describeTarget(target) : undefined,
      details: { ...details, eventSequence }
    };
    await sendRuntimeMessage({ type: "observer:event", payload });
  }

  function interactionDetails(event: Event, target: Element | undefined, captureInputValues: boolean): Record<string, unknown> {
    const details: Record<string, unknown> = {
      url: window.location.href,
      tag: target?.tagName.toLowerCase(),
      role: target ? inferRole(target) : undefined,
      id: target?.id || undefined,
      type: target?.getAttribute("type") || undefined,
      label: target ? getAccessibleName(target) : undefined,
      context: target ? contextFor(target) : undefined,
      targetArea: target ? interactionArea(target) : undefined,
      coordinates: interactionCoordinates(event),
      click: clickDetails(event, target),
      pointer: pointerDetails(event),
      input: inputDetails(event, target, captureInputValues),
      keyboard: keyboardDetails(event, target)
    };
    return details;
  }

  function interactionArea(target: Element): { x: number; y: number; width: number; height: number } {
    const rect = target.getBoundingClientRect();
    return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
  }

  function interactionCoordinates(event: Event): Record<string, number> | undefined {
    if (!(event instanceof MouseEvent)) return undefined;
    return { clientX: event.clientX, clientY: event.clientY, pageX: event.pageX, pageY: event.pageY, screenX: event.screenX, screenY: event.screenY };
  }

  function modifiers(event: MouseEvent | KeyboardEvent): Record<string, boolean> {
    return { altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey };
  }

  function buttonName(button: number): string {
    return button === 0 ? "left" : button === 1 ? "middle" : button === 2 ? "right" : button === 3 ? "back" : button === 4 ? "forward" : "none";
  }

  function clickDetails(event: Event, target?: Element): Record<string, unknown> | undefined {
    if (!(event instanceof MouseEvent) || !["click", "dblclick", "contextmenu"].includes(event.type)) return undefined;
    return {
      button: buttonName(event.button),
      buttons: event.buttons,
      clickCount: event.detail || (event.type === "dblclick" ? 2 : 1),
      eventDetail: event.detail,
      coordinates: interactionCoordinates(event),
      targetArea: target ? interactionArea(target) : undefined,
      modifiers: modifiers(event)
    };
  }

  function pointerDetails(event: Event): Record<string, unknown> | undefined {
    if (!(event instanceof PointerEvent) || !["pointerdown", "pointerup"].includes(event.type)) return undefined;
    return {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      pressure: event.pressure,
      button: buttonName(event.button),
      buttons: event.buttons,
      coordinates: interactionCoordinates(event),
      modifiers: modifiers(event)
    };
  }

  function controlValue(target: Element): string | undefined {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return target.value;
    if (target instanceof HTMLElement && target.isContentEditable) return target.innerText;
    return undefined;
  }

  function inputDetails(event: Event, target: Element | undefined, captureInputValues: boolean): Record<string, unknown> | undefined {
    if (!target || !["beforeinput", "input", "change"].includes(event.type)) return undefined;
    const value = controlValue(target);
    if (value === undefined) return undefined;
    const sensitive = isSensitiveElement(target);
    const valueCapture = sensitive ? "masked" : captureInputValues ? "captured" : "omitted";
    return {
      inputType: event instanceof InputEvent ? event.inputType : undefined,
      data: event instanceof InputEvent && !sensitive ? event.data || undefined : undefined,
      value: valueCapture === "captured" ? value : undefined,
      valueLength: value.length,
      valueCapture,
      fieldType: target.getAttribute("type") || target.tagName.toLowerCase(),
      checked: target instanceof HTMLInputElement && ["checkbox", "radio"].includes(target.type) ? target.checked : undefined,
      selectedText: target instanceof HTMLSelectElement ? normalizeText(target.selectedOptions[0]?.textContent) : undefined
    };
  }

  function keyboardDetails(event: Event, target?: Element): Record<string, unknown> | undefined {
    if (!(event instanceof KeyboardEvent) || !["keydown", "keyup"].includes(event.type)) return undefined;
    const sensitive = target ? isSensitiveElement(target) : false;
    return { key: sensitive ? "[MASKED]" : event.key, code: event.code, repeat: event.repeat, keyCapture: sensitive ? "masked" : "captured", modifiers: modifiers(event) };
  }

  function drainMutations(): RuntimeMutation[] {
    const drained = mutations;
    mutations = [];
    return drained;
  }

  function extractElements(): MappedElement[] {
    const candidates = Array.from(document.querySelectorAll(candidateSelector()));
    return candidates
      .filter((element) => isVisible(element) || isClickable(element) || isEditable(element))
      .slice(0, MAX_ELEMENTS)
      .map((element, index) => mapElement(element, index));
  }

  function mapElement(element: Element, index: number): MappedElement {
    const rect = element.getBoundingClientRect();
    const tag = element.tagName.toLowerCase();
    const text = normalizeText((element as HTMLElement).innerText || element.textContent);
    const role = inferRole(element);
    const raw = {
      tag,
      text,
      role,
      accessibleName: getAccessibleName(element),
      ariaLabel: normalizeText(element.getAttribute("aria-label")) || undefined,
      id: element.getAttribute("id") || undefined,
      className: element.getAttribute("class") || undefined,
      type: element.getAttribute("type") || undefined,
      suggestedCssSelector: structuralCssSelector(element),
      xpath: xpathFor(element),
      position: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      },
      visible: isVisible(element),
      clickable: isClickable(element),
      editable: isEditable(element),
      enabled: isEnabled(element),
      state: stateFor(element),
      context: contextFor(element),
      attributes: attributesFor(element)
    };

    const mapped: MappedElement = {
      ...raw,
      elementId: buildElementId(raw, index)
    };
    mapped.suggestedPlaywrightSelector = buildPlaywrightSelector(mapped);
    return mapped;
  }

  function candidateSelector(): string {
    return [
      "a[href]",
      "button",
      "input",
      "textarea",
      "select",
      "summary",
      "label",
      "details",
      "dialog",
      "[role]",
      "[aria-label]",
      "[aria-labelledby]",
      "[aria-expanded]",
      "[tabindex]",
      "[contenteditable='true']",
      "[data-testid]",
      "[data-test]",
      "[data-qa]",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6"
    ].join(",");
  }

  function normalizeText(value: string | null | undefined): string {
    return (value ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  }

  function isVisible(element: Element): boolean {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.opacity !== "0" &&
      rect.bottom >= 0 &&
      rect.right >= 0 &&
      rect.top <= window.innerHeight &&
      rect.left <= window.innerWidth
    );
  }

  function inferRole(element: Element): string | undefined {
    const explicit = element.getAttribute("role");
    if (explicit) return explicit;
    const tag = element.tagName.toLowerCase();
    const type = element.getAttribute("type")?.toLowerCase();
    if (tag === "button") return "button";
    if (tag === "a" && element.hasAttribute("href")) return "link";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (tag === "input") {
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "range") return "slider";
      if (["button", "submit", "reset"].includes(type ?? "")) return "button";
      return "textbox";
    }
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "dialog") return "dialog";
    if (tag === "summary") return "button";
    return undefined;
  }

  function getAccessibleName(element: Element): string | undefined {
    const ariaLabel = normalizeText(element.getAttribute("aria-label"));
    if (ariaLabel) return ariaLabel;

    const labelledBy = getReferencedText(element.getAttribute("aria-labelledby"));
    if (labelledBy) return labelledBy;

    const label = getLabelText(element);
    if (label) return label;

    const alt = normalizeText(element.getAttribute("alt"));
    if (alt) return alt;

    const title = normalizeText(element.getAttribute("title"));
    if (title) return title;

    const placeholder = normalizeText(element.getAttribute("placeholder"));
    if (placeholder) return placeholder;

    const text = normalizeText(element.textContent);
    return text || undefined;
  }

  function getLabelText(element: Element): string | undefined {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
      const labels = Array.from(element.labels ?? []).map((label) => normalizeText(label.innerText || label.textContent));
      const direct = labels.find(Boolean);
      if (direct) return direct;
    }

    const id = element.getAttribute("id");
    if (id) {
      const label = document.querySelector(`label[for="${cssEscape(id)}"]`);
      const labelText = normalizeText(label?.textContent);
      if (labelText) return labelText;
    }

    return undefined;
  }

  function getReferencedText(ids: string | null): string | undefined {
    if (!ids) return undefined;
    return normalizeText(
      ids
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
    );
  }

  function isClickable(element: Element): boolean {
    const tag = element.tagName.toLowerCase();
    const role = inferRole(element);
    const style = window.getComputedStyle(element);
    const tabindex = element.getAttribute("tabindex");
    return (
      ["button", "a", "summary", "details"].includes(tag) ||
      ["button", "link", "menuitem", "tab", "option", "checkbox", "radio", "switch"].includes(role ?? "") ||
      element.hasAttribute("onclick") ||
      style.cursor === "pointer" ||
      (tabindex !== null && Number(tabindex) >= 0)
    );
  }

  function isEditable(element: Element): boolean {
    const tag = element.tagName.toLowerCase();
    const type = element.getAttribute("type")?.toLowerCase();
    if (element.getAttribute("contenteditable") === "true") return true;
    if (tag === "textarea" || tag === "select") return true;
    if (tag !== "input") return false;
    return !["button", "submit", "reset", "checkbox", "radio", "hidden", "image"].includes(type ?? "text");
  }

  function isEnabled(element: Element): boolean {
    const disabled = element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";
    return !disabled;
  }

  function stateFor(element: Element): ElementState {
    const state: ElementState = {};
    const sensitive = isSensitiveElement(element);
    if (element instanceof HTMLInputElement) {
      if (["checkbox", "radio"].includes(element.type)) state.checked = element.checked;
      if (!sensitive && !["password", "hidden"].includes(element.type)) state.valueLength = element.value.length;
    }
    if (element instanceof HTMLSelectElement && !sensitive) {
      state.valueLength = element.value.length;
      state.selectedText = normalizeText(element.selectedOptions[0]?.textContent);
    }
    if (element.getAttribute("aria-selected") !== null) state.selected = element.getAttribute("aria-selected") === "true";
    if (element.getAttribute("aria-expanded") !== null) state.expanded = element.getAttribute("aria-expanded") === "true";
    if (element.getAttribute("aria-pressed") !== null) state.pressed = element.getAttribute("aria-pressed") === "true";
    if (element.getAttribute("aria-current") !== null) state.current = element.getAttribute("aria-current") || true;
    if (element.getAttribute("aria-disabled") !== null || element.hasAttribute("disabled")) state.disabled = !isEnabled(element);
    return state;
  }

  function attributesFor(element: Element): Record<string, string> {
    const names = [
      "href",
      "target",
      "name",
      "placeholder",
      "title",
      "alt",
      "data-testid",
      "data-test",
      "data-qa",
      "aria-expanded",
      "aria-selected",
      "aria-pressed",
      "aria-current",
      "aria-disabled"
    ];
    const attributes: Record<string, string> = {};
    for (const name of names) {
      const value = element.getAttribute(name);
      if (value !== null) attributes[name] = value;
    }
    return attributes;
  }

  function isSensitiveElement(element: Element): boolean {
    const values = [
      element.getAttribute("type"),
      element.getAttribute("name"),
      element.getAttribute("id"),
      element.getAttribute("autocomplete"),
      element.getAttribute("aria-label"),
      element.getAttribute("placeholder")
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return /password|passwd|secret|token|cpf|ssn|card|credit|cvv|cvc|email|e-mail|mail|phone|telefone/.test(values);
  }

  function contextFor(element: Element): string | undefined {
    const contexts: Array<[string, string]> = [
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
  }

  function structuralCssSelector(element: Element): string {
    const unique = firstUniqueSelector(element);
    if (unique) return unique;

    const parts: string[] = [];
    let current: Element | null = element;
    while (current && current.nodeType === Node.ELEMENT_NODE && current !== document.body) {
      const tag = current.tagName.toLowerCase();
      const parent: Element | null = current.parentElement;
      if (!parent) break;
      const sameTagSiblings = Array.from(parent.children).filter((child: Element) => child.tagName === current!.tagName);
      const index = sameTagSiblings.indexOf(current) + 1;
      parts.unshift(sameTagSiblings.length > 1 ? `${tag}:nth-of-type(${index})` : tag);
      current = parent;
    }
    return `body > ${parts.join(" > ")}`;
  }

  function firstUniqueSelector(element: Element): string | undefined {
    const candidates: string[] = [];
    for (const attr of ["data-testid", "data-test", "data-qa"]) {
      const value = element.getAttribute(attr);
      if (value) candidates.push(attrSelector(attr, value));
    }

    const id = element.getAttribute("id");
    if (id) candidates.push(`#${cssEscape(id)}`);

    const aria = element.getAttribute("aria-label");
    if (aria) candidates.push(`${element.tagName.toLowerCase()}${attrSelector("aria-label", aria)}`);

    for (const selector of candidates) {
      try {
        if (document.querySelectorAll(selector).length === 1) return selector;
      } catch {
        // Ignore invalid selectors and continue to structural fallback.
      }
    }

    return undefined;
  }

  function xpathFor(element: Element): string {
    const parts: string[] = [];
    let current: Element | null = element;
    while (current && current.nodeType === Node.ELEMENT_NODE) {
      const tag = current.tagName.toLowerCase();
      if (current.id) {
        parts.unshift(`*[@id="${current.id.replace(/"/g, '\\"')}"]`);
        break;
      }
      const parent: Element | null = current.parentElement;
      const siblings = parent ? Array.from(parent.children).filter((child: Element) => child.tagName === current!.tagName) : [];
      const index = siblings.indexOf(current) + 1;
      parts.unshift(`${tag}${siblings.length > 1 ? `[${index}]` : ""}`);
      current = parent;
    }
    return `/${parts.join("/")}`;
  }

  function approximateAriaSnapshot(elements: MappedElement[]): string {
    return elements
      .filter((element) => element.role || element.accessibleName || element.text)
      .slice(0, 200)
      .map((element) => `${element.role ?? element.tag}: ${element.accessibleName || element.text || element.ariaLabel || ""}`.trim())
      .join("\n");
  }

  function installIntersectionObserver(elements: MappedElement[]): void {
    if (!("IntersectionObserver" in window)) return;
    if (!intersectionObserver) {
      intersectionObserver = new IntersectionObserver(() => scheduleSnapshot("intersection_change"), {
        threshold: [0, 0.1, 0.5, 1]
      });
    }

    for (const mapped of elements) {
      const selector = mapped.suggestedCssSelector;
      if (!selector) continue;
      try {
        const element = document.querySelector(selector);
        if (element && !observedForIntersection.has(element)) {
          observedForIntersection.add(element);
          intersectionObserver.observe(element);
        }
      } catch {
        // Ignore invalid selectors.
      }
    }
  }

  function buildElementId(element: Omit<MappedElement, "elementId" | "suggestedPlaywrightSelector">, index: number): string {
    const base = [
      element.tag,
      element.role ?? "",
      element.accessibleName ?? element.text ?? "",
      element.suggestedCssSelector ?? element.xpath ?? "",
      index.toString()
    ].join("|");

    return `el_${hashString(base).slice(0, 10)}`;
  }

  function buildPlaywrightSelector(element: MappedElement): string | undefined {
    for (const attribute of ["data-testid", "data-test", "data-qa"]) {
      const value = element.attributes[attribute];
      if (value) return `getByTestId(${quote(value)})`;
    }

    if (element.role && element.accessibleName) {
      return `getByRole(${quote(element.role)}, { name: ${quote(element.accessibleName)} })`;
    }

    if (element.editable && element.accessibleName) {
      return `getByLabel(${quote(element.accessibleName)})`;
    }

    const placeholder = element.attributes.placeholder;
    if (placeholder) {
      return `getByPlaceholder(${quote(placeholder)})`;
    }

    if (element.text && element.text.length <= 80) {
      return `getByText(${quote(element.text)}, { exact: true })`;
    }

    if (element.id && isLikelyStableId(element.id)) {
      return `locator("#${cssEscape(element.id)}")`;
    }

    if (element.suggestedCssSelector) {
      return `locator(${quote(element.suggestedCssSelector)})`;
    }

    if (element.xpath) {
      return `locator(${quote(`xpath=${element.xpath}`)})`;
    }

    return undefined;
  }

  function isLikelyStableId(value: string): boolean {
    if (value.length > 80) return false;
    if (/^[0-9]+$/.test(value)) return false;
    if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(value)) return false;
    if (/[a-f0-9]{16,}/i.test(value)) return false;
    return true;
  }

  function describeTarget(target: EventTarget | null): string {
    if (!(target instanceof Element)) return "unknown";
    const id = target.id ? `#${target.id}` : "";
    const role = target.getAttribute("role") ? `[role=${target.getAttribute("role")}]` : "";
    return `${target.tagName.toLowerCase()}${id}${role}`;
  }

  function attrSelector(name: string, value: string): string {
    return `[${name}="${value.replace(/"/g, '\\"')}"]`;
  }

  function cssEscape(value: string): string {
    const css = (globalThis as typeof globalThis & { CSS?: { escape?: (raw: string) => string } }).CSS;
    if (css?.escape) return css.escape(value);
    return value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
  }

  function quote(value: string): string {
    return JSON.stringify(value);
  }

  function hashString(value: string): string {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }

  function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
  }

  function sendRuntimeMessage<T = unknown>(message: unknown): Promise<T | undefined> {
    return new Promise((resolve) => {
      try {
        chromeApi.runtime.sendMessage(message, (response) => {
          void chromeApi.runtime.lastError;
          resolve(response as T);
        });
      } catch {
        resolve(undefined);
      }
    });
  }
})();
