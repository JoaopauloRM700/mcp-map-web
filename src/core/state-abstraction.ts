import { hashString } from "./selectors.js";
import type { MappedElement, PageState, StateStability } from "./types.js";

export const STATE_CANONICALIZATION_VERSION = "0.1" as const;

export interface CanonicalElement {
  tag: string;
  role: string;
  accessibleName: string;
  text: string;
  context: string;
  type: string;
  visible: boolean;
  clickable: boolean;
  editable: boolean;
  enabled: boolean;
  state: {
    checked?: boolean;
    selected?: boolean;
    expanded?: boolean;
    pressed?: boolean;
    current?: string | boolean;
    disabled?: boolean;
    valueState?: "empty" | "non-empty";
    selectedText?: string;
  };
  attributes: Record<string, string>;
}

export interface CanonicalStateSignature {
  route: string;
  title: string;
  elements: CanonicalElement[];
  ariaSnapshot: string;
}

export interface CanonicalState {
  version: typeof STATE_CANONICALIZATION_VERSION;
  key: string;
  signature: CanonicalStateSignature;
  stable: boolean;
  eligibleForGraph: boolean;
}

type StateObservation = Pick<PageState, "url" | "title" | "elements" | "ariaSnapshot" | "stability">;

const TRACKING_PARAMETER_NAMES = new Set(["fbclid", "gclid", "mc_cid", "mc_eid"]);
const UUID_PATTERN = /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;
const ISO_TIMESTAMP_PATTERN = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})\b/gi;
const ACCESSIBILITY_REF_PATTERN = /\s*\[ref=[^\]]+\]/gi;

export function canonicalizeState(observation: StateObservation): CanonicalState {
  const signature: CanonicalStateSignature = {
    route: normalizeRoute(observation.url),
    title: normalizeText(observation.title),
    elements: observation.elements.map(canonicalizeElement).sort(compareCanonicalElements),
    ariaSnapshot: normalizeAccessibilitySnapshot(observation.ariaSnapshot)
  };
  const stable = observation.stability !== "unstable";

  return {
    version: STATE_CANONICALIZATION_VERSION,
    key: hashString(JSON.stringify(signature)),
    signature,
    stable,
    eligibleForGraph: stable
  };
}

export function areEquivalentStates(left: PageState, right: PageState): boolean {
  return canonicalizeState(left).key === canonicalizeState(right).key;
}

export function normalizeRoute(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const query = [...url.searchParams.entries()]
      .filter(([name]) => !isTrackingParameter(name))
      .sort(([leftName, leftValue], [rightName, rightValue]) =>
        compareStrings(`${leftName}\u0000${leftValue}`, `${rightName}\u0000${rightValue}`)
      )
      .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
      .join("&");

    return `${url.origin}${url.pathname || "/"}${query ? `?${query}` : ""}${url.hash}`;
  } catch {
    return normalizeText(rawUrl);
  }
}

export function normalizeText(value: string | undefined): string {
  return (value ?? "")
    .replace(UUID_PATTERN, "<uuid>")
    .replace(ISO_TIMESTAMP_PATTERN, "<timestamp>")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalizeElement(element: MappedElement): CanonicalElement {
  const state = element.state ?? {};
  const canonicalState: CanonicalElement["state"] = {
    checked: state.checked,
    selected: state.selected,
    expanded: state.expanded,
    pressed: state.pressed,
    current: typeof state.current === "string" ? normalizeText(state.current) : state.current,
    disabled: state.disabled,
    selectedText: normalizeText(state.selectedText)
  };

  if (state.valueLength !== undefined) {
    canonicalState.valueState = state.valueLength > 0 ? "non-empty" : "empty";
  }

  return {
    tag: normalizeText(element.tag).toLowerCase(),
    role: normalizeText(element.role).toLowerCase(),
    accessibleName: normalizeText(element.accessibleName),
    text: normalizeText(element.text),
    context: normalizeText(element.context).toLowerCase(),
    type: normalizeText(element.type).toLowerCase(),
    visible: element.visible,
    clickable: element.clickable,
    editable: element.editable,
    enabled: element.enabled,
    state: compactState(canonicalState),
    attributes: canonicalAttributes(element.attributes, element)
  };
}

function canonicalAttributes(attributes: Record<string, string>, element: MappedElement): Record<string, string> {
  const names = ["data-testid", "data-test", "data-qa", "name", "placeholder"];
  const selected: Record<string, string> = {};

  for (const name of names) {
    const value = attributes[name];
    if (value !== undefined) selected[name] = normalizeText(value);
  }

  const href = attributes.href;
  if (href !== undefined) selected.href = normalizeHref(href, element);

  return Object.fromEntries(Object.entries(selected).sort(([left], [right]) => compareStrings(left, right)));
}

function normalizeHref(value: string, element: MappedElement): string {
  const baseUrl = element.attributes?.baseUrl;
  if (!baseUrl) return normalizeText(value);

  try {
    return normalizeRoute(new URL(value, baseUrl).toString());
  } catch {
    return normalizeText(value);
  }
}

function compactState(state: CanonicalElement["state"]): CanonicalElement["state"] {
  return Object.fromEntries(Object.entries(state).filter(([, value]) => value !== undefined)) as CanonicalElement["state"];
}

function compareCanonicalElements(left: CanonicalElement, right: CanonicalElement): number {
  return compareStrings(JSON.stringify(left), JSON.stringify(right));
}

function normalizeAccessibilitySnapshot(snapshot: string | undefined): string {
  return normalizeText(snapshot).replace(ACCESSIBILITY_REF_PATTERN, "");
}

function isTrackingParameter(name: string): boolean {
  const normalized = name.toLowerCase();
  return normalized.startsWith("utm_") || TRACKING_PARAMETER_NAMES.has(normalized);
}

function compareStrings(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}
