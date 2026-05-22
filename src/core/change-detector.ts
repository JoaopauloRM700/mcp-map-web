import { hashString } from "./selectors.js";
import type { PageState, RuntimeMutation, StateChange } from "./types.js";

export function createStateHash(state: Pick<PageState, "url" | "title" | "elements" | "ariaSnapshot">): string {
  const elementSignature = state.elements
    .map((element) =>
      [
        element.tag,
        element.role ?? "",
        element.accessibleName ?? "",
        element.text ?? "",
        element.context ?? "",
        JSON.stringify(element.state)
      ].join(":")
    )
    .join("|");
  return hashString([state.url, state.title, state.ariaSnapshot ?? "", elementSignature].join("\n"));
}

export function detectStateChange(
  before: PageState,
  after: PageState,
  trigger: string,
  mutations: RuntimeMutation[] = [],
  index = 0
): StateChange {
  const beforeKeys = new Set(before.elements.map(elementKey));
  const afterKeys = new Set(after.elements.map(elementKey));
  const elementsAdded = [...afterKeys].filter((key) => !beforeKeys.has(key)).length;
  const elementsRemoved = [...beforeKeys].filter((key) => !afterKeys.has(key)).length;
  const types = classifyChange(before, after, elementsAdded, elementsRemoved);

  return {
    id: `change_${index.toString().padStart(3, "0")}`,
    timestamp: new Date().toISOString(),
    trigger,
    beforeUrl: before.url,
    afterUrl: after.url,
    beforeTitle: before.title,
    afterTitle: after.title,
    beforeHash: before.domHash,
    afterHash: after.domHash,
    types,
    summary: summarize(types, elementsAdded, elementsRemoved),
    elementsAdded,
    elementsRemoved,
    mutationsObserved: mutations.length,
    screenshotPath: after.screenshotPath
  };
}

export function hasRelevantChange(before: PageState, after: PageState): boolean {
  return before.url !== after.url || before.title !== after.title || before.domHash !== after.domHash;
}

function classifyChange(before: PageState, after: PageState, elementsAdded: number, elementsRemoved: number): string[] {
  const types = new Set<string>();
  if (before.url !== after.url) types.add("route_changed");
  if (before.title !== after.title) types.add("title_changed");

  const beforeModalCount = countContext(before, "modal");
  const afterModalCount = countContext(after, "modal");
  if (afterModalCount > beforeModalCount) types.add("modal_opened");
  if (afterModalCount < beforeModalCount) types.add("modal_closed");

  const beforeExpanded = countExpanded(before, true);
  const afterExpanded = countExpanded(after, true);
  if (afterExpanded > beforeExpanded) types.add("menu_expanded");
  if (afterExpanded < beforeExpanded) types.add("menu_collapsed");

  if (selectedTabSignature(before) !== selectedTabSignature(after)) types.add("tab_changed");
  if (messageSignature(before) !== messageSignature(after)) types.add("message_changed");
  if (tableListSignature(before) !== tableListSignature(after)) types.add("table_or_list_updated");
  if (before.domHash !== after.domHash || elementsAdded > 0 || elementsRemoved > 0) types.add("dom_changed");

  if (types.size === 0) types.add("no_relevant_change");
  return [...types];
}

function summarize(types: string[], added: number, removed: number): string {
  if (types.includes("no_relevant_change")) return "No relevant page state change detected.";
  return `Detected ${types.join(", ")} with ${added} elements added and ${removed} removed.`;
}

function elementKey(element: PageState["elements"][number]): string {
  return [element.tag, element.role ?? "", element.accessibleName ?? "", element.text ?? "", element.context ?? ""].join("|");
}

function countContext(state: PageState, context: string): number {
  return state.elements.filter((element) => element.context === context || element.role === context).length;
}

function countExpanded(state: PageState, expected: boolean): number {
  return state.elements.filter((element) => element.state.expanded === expected).length;
}

function selectedTabSignature(state: PageState): string {
  return state.elements
    .filter((element) => element.role === "tab")
    .map((element) => `${element.accessibleName ?? element.text}:${element.state.selected}:${element.state.current}`)
    .join("|");
}

function messageSignature(state: PageState): string {
  return state.elements
    .filter((element) => ["alert", "status"].includes(element.role ?? "") || /error|success|erro|sucesso/i.test(element.text))
    .map((element) => `${element.role}:${element.text}`)
    .join("|");
}

function tableListSignature(state: PageState): string {
  return state.elements
    .filter((element) => ["row", "listitem"].includes(element.role ?? "") || element.context === "table")
    .map((element) => `${element.role}:${element.text}`)
    .join("|");
}
