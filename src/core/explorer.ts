import type { Page } from "playwright";
import { detectStateChange, hasRelevantChange } from "./change-detector.js";
import { createGraphSession } from "./graph-session.js";
import { buildActionCandidates } from "./safety.js";
import type { ExplorationAction, ExplorationGraph } from "./exploration-graph.js";
import type { ActionCandidate, InteractionMetadata, MapLog, NormalizedMapperOptions, PageState, RuntimeInteraction, RuntimeMutation, StateChange } from "./types.js";

export interface ExploreResult {
  actionsAvailable: ActionCandidate[];
  stateChanges: StateChange[];
  currentState: PageState;
  explorationGraph: ExplorationGraph;
}

export type CaptureState = (label: string) => Promise<PageState>;
export type ReadMutations = () => Promise<RuntimeMutation[]>;
export type ReadInteractions = () => Promise<RuntimeInteraction[]>;

export async function explorePage(
  page: Page,
  initialState: PageState,
  options: NormalizedMapperOptions,
  captureState: CaptureState,
  readMutations: ReadMutations,
  readInteractions: ReadInteractions,
  logs: MapLog[]
): Promise<ExploreResult> {
  const actionsAvailable = buildActionCandidates(initialState, 0);
  const stateChanges: StateChange[] = [];
  const visitedHashes = new Set<string>([initialState.domHash]);
  const graphSession = createGraphSession(initialState.sessionId ?? createFallbackSessionId(initialState), initialState);
  let currentState = initialState;
  let interactionCount = 0;

  for (const action of actionsAvailable) {
    if (interactionCount >= options.maxInteractions) break;
    if (action.depth > options.depth) continue;

    const before = currentState;
    try {
      const locator = action.selectorType === "xpath" ? page.locator(`xpath=${action.selector}`).first() : page.locator(action.selector).first();
      await locator.scrollIntoViewIfNeeded({ timeout: 1500 }).catch(() => undefined);
      await locator.click({ timeout: 2500, trial: true });
      await locator.click({ timeout: 5000 });
      interactionCount += 1;

      await waitForInteractionSettle(page);
      const after = await captureState(`after-${interactionCount}`);
      const mutations = await readMutations();
      const interactions = await readInteractions();
      const actionMetadata = buildActionInteractionMetadata(interactions);
      const change = detectStateChange(before, after, action.label, mutations, stateChanges.length + 1);
      stateChanges.push(change);
      graphSession.transition(after, toExplorationAction(action, actionMetadata), decisionInput(action, actionsAvailable));

      if (hasRelevantChange(before, after) && !visitedHashes.has(after.domHash)) {
        visitedHashes.add(after.domHash);
        currentState = after;
      } else {
        currentState = after;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      graphSession.recordAttempt({
        fromStateId: graphSession.currentStateId,
        action: toExplorationAction(action),
        status: "failed",
        reason: message
      }, decisionInput(action, actionsAvailable));
      logs.push({
        timestamp: new Date().toISOString(),
        level: "warn",
        message: `Could not interact with candidate: ${action.label}`,
        details: message
      });
      stateChanges.push({
        id: `change_${(stateChanges.length + 1).toString().padStart(3, "0")}`,
        timestamp: new Date().toISOString(),
        trigger: action.label,
        beforeUrl: before.url,
        afterUrl: before.url,
        beforeTitle: before.title,
        afterTitle: before.title,
        beforeHash: before.domHash,
        afterHash: before.domHash,
        types: ["interaction_error"],
        summary: "Interaction failed before a new state could be captured.",
        elementsAdded: 0,
        elementsRemoved: 0,
        mutationsObserved: 0,
        error: message
      });
    }
  }

  return {
    actionsAvailable,
    stateChanges,
    currentState,
    explorationGraph: graphSession.graph
  };
}

function toExplorationAction(action: ActionCandidate, interactionMetadata?: InteractionMetadata): ExplorationAction {
  return {
    elementId: action.elementId,
    label: action.label,
    selector: action.selector,
    selectorType: action.selectorType,
    risk: action.risk,
    actionType: "click",
    decisionReason: action.reason,
    policy: "safe-sequential-v0",
    origin: "automated",
    interactionMetadata
  };
}

function buildActionInteractionMetadata(interactions: RuntimeInteraction[]): InteractionMetadata | undefined {
  if (!interactions.length) return undefined;
  const primary = [...interactions].reverse().find((interaction) => ["click", "dblclick", "contextmenu"].includes(interaction.type)) ?? interactions.at(-1);
  if (!primary) return undefined;
  return {
    ...(primary.details ?? {}),
    target: primary.target,
    eventSequence: primary.sequence,
    eventTrace: interactions.map((interaction) => ({
      sequence: interaction.sequence,
      timestamp: interaction.timestamp,
      type: interaction.type,
      target: interaction.target,
      details: interaction.details
    }))
  };
}

function decisionInput(selected: ActionCandidate, candidates: ActionCandidate[]) {
  return {
    actor: "policy" as const,
    policy: "safe-sequential-v0",
    rationale: selected.reason,
    alternatives: candidates.map((candidate, index) => ({
      action: toExplorationAction(candidate),
      rank: index + 1,
      selection: candidate.elementId === selected.elementId ? "selected" as const : "not_selected" as const,
      reason: candidate.elementId === selected.elementId ? "Selected by the current policy." : "Not selected at this decision point."
    }))
  };
}

function createFallbackSessionId(initialState: PageState): string {
  return `session_${initialState.capturedAt.replace(/[^0-9A-Za-z]+/g, "_").replace(/^_+|_+$/g, "")}`;
}

async function waitForInteractionSettle(page: Page): Promise<void> {
  await page.waitForLoadState("domcontentloaded", { timeout: 3000 }).catch(() => undefined);
  await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => undefined);
  await page.waitForTimeout(400);
}
