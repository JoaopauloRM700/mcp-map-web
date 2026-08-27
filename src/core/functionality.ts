import { hashString } from "./selectors.js";
import { normalizeRoute } from "./state-abstraction.js";
import type { MappedElement, PageState } from "./types.js";

export type FunctionalityKind = "navigation" | "button" | "form_field" | "toggle" | "disclosure" | "tab" | "interactive";
export type FunctionalityVerificationStatus = "unverified" | "verified";
export type FunctionalityCheckBasis = "interaction_observed" | "action_executed" | "manual_confirmation" | "blocked" | "failed";

export interface DerivedFunctionality {
  key: string;
  pageKey: string;
  route: string;
  kind: FunctionalityKind;
  label: string;
  elementId: string;
  domId?: string;
  href?: string;
  role?: string;
  selector: string;
  selectorType: "css" | "xpath";
  context?: string;
}

export function deriveFunctionalities(state: PageState): DerivedFunctionality[] {
  const pageKey = pageKeyForUrl(state.url);
  return state.elements.filter(isFunctionalElement).map((element) => {
    const kind = functionalityKind(element);
    const selector = element.suggestedCssSelector || element.xpath || element.elementId;
    const selectorType = element.suggestedCssSelector || !element.xpath ? "css" : "xpath";
    const label = element.accessibleName || element.text || element.id || element.role || element.tag;
    const identity = [
      pageKey,
      kind,
      element.role || "",
      label,
      stableAttribute(element),
      element.attributes.href || "",
      element.context || "",
      selector
    ].join("|");

    return {
      key: `functionality_${hashString(identity)}`,
      pageKey,
      route: pageKey,
      kind,
      label: label.slice(0, 160),
      elementId: element.elementId,
      domId: element.id,
      href: element.attributes.href,
      role: element.role,
      selector,
      selectorType,
      context: element.context
    };
  });
}

export function pageKeyForUrl(rawUrl: string): string {
  return normalizeRoute(rawUrl);
}

function isFunctionalElement(element: MappedElement): boolean {
  return element.clickable || element.editable || ["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "combobox", "textbox"].includes(element.role || "");
}

function functionalityKind(element: MappedElement): FunctionalityKind {
  if (element.role === "link" || element.tag === "a") return "navigation";
  if (element.role === "tab") return "tab";
  if (element.role === "checkbox" || element.role === "radio" || element.role === "switch" || element.type === "checkbox" || element.type === "radio") return "toggle";
  if (element.state.expanded !== undefined || element.attributes["aria-expanded"] !== undefined) return "disclosure";
  if (element.editable || ["combobox", "textbox"].includes(element.role || "")) return "form_field";
  if (element.role === "button" || element.tag === "button" || element.tag === "summary") return "button";
  return "interactive";
}

function stableAttribute(element: MappedElement): string {
  return element.attributes["data-testid"] || element.attributes["data-test"] || element.attributes["data-qa"] || element.id || "";
}
