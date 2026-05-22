import type { Page } from "playwright";
import { buildElementId, buildPlaywrightSelector } from "./selectors.js";
import type { MappedElement } from "./types.js";

type RawElement = Omit<MappedElement, "elementId" | "suggestedPlaywrightSelector">;

export async function extractElements(page: Page): Promise<MappedElement[]> {
  const rawElements = await page.evaluate<RawElement[]>(() => {
    const candidateSelector = [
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

    const cssEscape = (value: string): string => {
      const css = (globalThis as typeof globalThis & { CSS?: { escape?: (raw: string) => string } }).CSS;
      if (css?.escape) return css.escape(value);
      return value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
    };

    const normalizeText = (value: string | null | undefined): string =>
      (value ?? "").replace(/\s+/g, " ").trim().slice(0, 300);

    const isVisible = (element: Element): boolean => {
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
    };

    const inferRole = (element: Element): string | undefined => {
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
    };

    const getLabelText = (element: Element): string | undefined => {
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
    };

    const getReferencedText = (ids: string | null): string | undefined => {
      if (!ids) return undefined;
      return normalizeText(
        ids
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ")
      );
    };

    const getAccessibleName = (element: Element): string | undefined => {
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
    };

    const isClickable = (element: Element): boolean => {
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
    };

    const isEditable = (element: Element): boolean => {
      const tag = element.tagName.toLowerCase();
      const type = element.getAttribute("type")?.toLowerCase();
      if (element.getAttribute("contenteditable") === "true") return true;
      if (tag === "textarea" || tag === "select") return true;
      if (tag !== "input") return false;
      return !["button", "submit", "reset", "checkbox", "radio", "hidden", "image"].includes(type ?? "text");
    };

    const isEnabled = (element: Element): boolean => {
      const disabled = element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";
      return !disabled;
    };

    const attrSelector = (name: string, value: string): string => `[${name}="${value.replace(/"/g, '\\"')}"]`;

    const firstUniqueSelector = (element: Element): string | undefined => {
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
          // Ignore invalid selectors and continue to a structural fallback.
        }
      }

      return undefined;
    };

    const structuralCssSelector = (element: Element): string => {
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
    };

    const xpathFor = (element: Element): string => {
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
    };

    const contextFor = (element: Element): string | undefined => {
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
    };

    const attributesFor = (element: Element): Record<string, string> => {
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
    };

    const stateFor = (element: Element) => {
      const state: Record<string, string | boolean | number> = {};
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
    return candidates
      .filter((element) => isVisible(element) || isClickable(element) || isEditable(element))
      .slice(0, 400)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const tag = element.tagName.toLowerCase();
        const text = normalizeText((element as HTMLElement).innerText || element.textContent);
        const role = inferRole(element);
        return {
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
      });
  });

  return rawElements.map((raw, index) => {
    const element: MappedElement = {
      ...raw,
      elementId: buildElementId(raw, index),
      suggestedPlaywrightSelector: undefined
    };
    element.suggestedPlaywrightSelector = buildPlaywrightSelector(element);
    return element;
  });
}
