import type { Page } from "playwright";
import { detectStateChange, hasRelevantChange } from "./change-detector.js";
import { buildActionCandidates } from "./safety.js";
import type { ActionCandidate, MapLog, NormalizedMapperOptions, PageState, RuntimeMutation, StateChange } from "./types.js";

export interface ExploreResult {
  actionsAvailable: ActionCandidate[];
  stateChanges: StateChange[];
  currentState: PageState;
}

export type CaptureState = (label: string) => Promise<PageState>;
export type ReadMutations = () => Promise<RuntimeMutation[]>;

export async function explorePage(
  page: Page,
  initialState: PageState,
  options: NormalizedMapperOptions,
  captureState: CaptureState,
  readMutations: ReadMutations,
  logs: MapLog[]
): Promise<ExploreResult> {
  const actionsAvailable = buildActionCandidates(initialState, 0);
  const stateChanges: StateChange[] = [];
  const visitedHashes = new Set<string>([initialState.domHash]);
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
      const change = detectStateChange(before, after, action.label, mutations, stateChanges.length + 1);
      stateChanges.push(change);

      if (hasRelevantChange(before, after) && !visitedHashes.has(after.domHash)) {
        visitedHashes.add(after.domHash);
        currentState = after;
      } else {
        currentState = after;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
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
    currentState
  };
}

async function waitForInteractionSettle(page: Page): Promise<void> {
  await page.waitForLoadState("domcontentloaded", { timeout: 3000 }).catch(() => undefined);
  await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => undefined);
  await page.waitForTimeout(400);
}
