import { canonicalizeState, type CanonicalElement, type CanonicalState } from "./state-abstraction.js";
import { hashString } from "./selectors.js";
import { deriveFunctionalities, pageKeyForUrl, type FunctionalityCheckBasis, type FunctionalityKind, type FunctionalityVerificationStatus } from "./functionality.js";
import type { InteractionMetadata, PageState } from "./types.js";

export type ActionOrigin = "automated" | "manual" | "passive";
export type DecisionActor = "human" | "policy" | "system";
export type FrontierMode = "decision" | "observation";
export type DecisionStatus = "selected" | "blocked" | "failed" | "observed";
export type DecisionTreeNodeKind = "root" | "decision" | "observation" | "backtrack";

export interface ExplorationAction {
  elementId: string;
  label: string;
  selector: string;
  selectorType: "css" | "xpath";
  risk: "low" | "medium";
  actionType?: string;
  decisionReason?: string;
  policy?: string;
  origin?: ActionOrigin;
  eventType?: string;
  interactionMetadata?: InteractionMetadata;
}

export interface StateNode {
  id: string;
  key: string;
  canonical: CanonicalState;
  sessionId: string;
  visitCount: number;
  depth: number;
  predecessorStateId?: string;
  predecessorEdgeId?: string;
  discoveredAt: string;
}

export interface TransitionEdge {
  id: string;
  attemptId: string;
  decisionId?: string;
  fromStateId: string;
  toStateId: string;
  action: ExplorationAction;
  outcome: "new_state" | "known_state" | "no_change";
  createdAt: string;
}

export interface ActionAttempt {
  id: string;
  fromStateId: string;
  action: ExplorationAction;
  decisionId?: string;
  status: "blocked" | "executed" | "failed" | "observed";
  outcome?: TransitionEdge["outcome"];
  toStateId?: string;
  edgeId?: string;
  reason?: string;
  createdAt: string;
}

export interface ElementMemory {
  id: string;
  key: string;
  signature: CanonicalElement;
  firstSeenStateId: string;
  lastSeenStateId: string;
  seenCount: number;
  stateIds: string[];
}

export interface InteractionRecord {
  id: string;
  sequence: number;
  kind: "action" | "observation";
  fromStateId: string;
  toStateId?: string;
  edgeId?: string;
  decisionId?: string;
  action: ExplorationAction;
  status: "blocked" | "executed" | "failed" | "observed";
  outcome?: TransitionEdge["outcome"];
  eventType?: string;
  metadata?: InteractionMetadata;
  createdAt: string;
}

export interface FunctionalityRecord {
  id: string;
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
  stateIds: string[];
  seenCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  verificationStatus: FunctionalityVerificationStatus;
  lastVerificationBasis?: FunctionalityCheckBasis;
  lastVerifiedAt?: string;
  lastVerifiedDecisionId?: string;
  lastVerifiedInteractionId?: string;
}

export type PageExplorationStatus = "in_progress" | "partially_explored" | "explored";

export interface PageExplorationRecord {
  pageKey: string;
  route: string;
  title: string;
  stateIds: string[];
  functionalityIds: string[];
  verifiedFunctionalityIds: string[];
  unverifiedFunctionalityIds: string[];
  status: PageExplorationStatus;
  visitCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  lastEnteredAt?: string;
  lastLeftAt?: string;
  lastLeftStateId?: string;
}

export interface PageExplorationHistoryEntry {
  id: string;
  sequence: number;
  type: "entered" | "updated" | "left";
  pageKey: string;
  stateId: string;
  previousPageKey?: string;
  status: PageExplorationStatus;
  functionalityIds: string[];
  verifiedFunctionalityIds: string[];
  unverifiedFunctionalityIds: string[];
  createdAt: string;
}

export interface FunctionalityCheckRecord {
  id: string;
  sequence: number;
  functionalityId: string;
  pageKey: string;
  stateId: string;
  status: FunctionalityVerificationStatus;
  basis: FunctionalityCheckBasis;
  decisionId?: string;
  interactionId?: string;
  edgeId?: string;
  note?: string;
  createdAt: string;
}

export type EvidenceKind = "screenshot" | "replay_step" | "console" | "network" | "trace";

export interface EvidenceRecord {
  id: string;
  kind: EvidenceKind;
  path?: string;
  description?: string;
  createdAt: string;
}

export interface AnomalyRecord {
  id: string;
  stateId: string;
  title: string;
  status: "suspected" | "confirmed" | "dismissed";
  severity?: "low" | "medium" | "high" | "critical";
  evidenceIds: string[];
  reproductionSteps: string[];
  createdAt: string;
}

export interface DecisionAlternative {
  action: ExplorationAction;
  rank?: number;
  score?: number;
  selection: "selected" | "not_selected" | "not_considered";
  reason?: string;
}

export interface DecisionInput {
  actor?: DecisionActor;
  policy?: string;
  rationale?: string;
  alternatives?: DecisionAlternative[];
}

export interface DecisionRecord {
  id: string;
  sequence: number;
  decisionNodeId: string;
  decisionPointStateId: string;
  actor: DecisionActor;
  policy?: string;
  rationale?: string;
  selectedAction: ExplorationAction;
  alternatives?: DecisionAlternative[];
  status: DecisionStatus;
  outcome?: TransitionEdge["outcome"];
  attemptId?: string;
  edgeId?: string;
  interactionId?: string;
  resultingStateId?: string;
  createdAt: string;
}

export interface BacktrackRecord {
  id: string;
  sequence: number;
  decisionNodeId: string;
  fromStateId: string;
  toStateId: string;
  replayPathStateIds: string[];
  replayEdgeIds: string[];
  actor: DecisionActor;
  mode: "logical" | "browser";
  reason: string;
  createdAt: string;
}

export interface HistoryEntry {
  id: string;
  sequence: number;
  type: "decision" | "observation" | "backtrack";
  stateId: string;
  resultingStateId?: string;
  createdAt: string;
}

export interface DecisionTreeNode {
  id: string;
  parentId?: string;
  kind: DecisionTreeNodeKind;
  stateId: string;
  resultingStateId?: string;
  decisionId?: string;
  interactionId?: string;
  backtrackId?: string;
  depth: number;
  childNodeIds: string[];
  createdAt: string;
}

export interface DecisionTree {
  rootNodeId: string;
  currentNodeId: string;
  nodes: Record<string, DecisionTreeNode>;
}

export interface ExplorationCoverage {
  discoveredStateIds: string[];
  observedStateIds: string[];
  executedStateIds: string[];
  observedEdgeIds: string[];
  executedEdgeIds: string[];
  elementIds: string[];
  interactionIds: string[];
  decisionIds: string[];
  backtrackIds: string[];
  functionalityIds: string[];
  verifiedFunctionalityIds: string[];
  pageKeys: string[];
  exploredPageKeys: string[];
  routeKeys: string[];
  frontierStateIds: string[];
  repeatedStateVisits: number;
  noChangeEdges: number;
  blockedAttempts: number;
  failedAttempts: number;
  observationCount: number;
  decisionCount: number;
  backtrackCount: number;
  functionalityCheckCount: number;
}

export interface CreateExplorationGraphOptions {
  frontierMode?: FrontierMode;
}

export interface RecordDecisionInput {
  decisionPointStateId: string;
  action: ExplorationAction;
  status: DecisionStatus;
  actor?: DecisionActor;
  policy?: string;
  rationale?: string;
  alternatives?: DecisionAlternative[];
  attemptId?: string;
  edgeId?: string;
  interactionId?: string;
  outcome?: TransitionEdge["outcome"];
  resultingStateId?: string;
  createdAt?: string;
}

export interface RecordObservationHistoryInput {
  stateId: string;
  action?: ExplorationAction;
  interactionId?: string;
  resultingStateId?: string;
  createdAt?: string;
}

export interface RecordBacktrackInput {
  fromStateId: string;
  toStateId: string;
  replayPathStateIds: string[];
  replayEdgeIds: string[];
  actor?: DecisionActor;
  mode?: "logical" | "browser";
  reason: string;
  createdAt?: string;
}

export interface RecordPageObservationInput {
  stateId: string;
  pageState: PageState;
  previousStateId?: string;
  createdAt?: string;
}

export interface RecordFunctionalityCheckInput {
  stateId: string;
  functionalityId?: string;
  elementId?: string;
  target?: string;
  metadata?: Record<string, unknown>;
  status: FunctionalityVerificationStatus;
  basis: FunctionalityCheckBasis;
  decisionId?: string;
  interactionId?: string;
  edgeId?: string;
  note?: string;
  createdAt?: string;
}

export interface ExplorationGraph {
  sessionId: string;
  canonicalizationVersion: string;
  frontierMode: FrontierMode;
  rootStateId: string;
  currentPageKey: string;
  states: Record<string, StateNode>;
  stateIdsByKey: Record<string, string>;
  edges: Record<string, TransitionEdge>;
  attempts: Record<string, ActionAttempt>;
  elements: Record<string, ElementMemory>;
  elementIdsByKey: Record<string, string>;
  interactions: Record<string, InteractionRecord>;
  functionalities: Record<string, FunctionalityRecord>;
  functionalityIdsByKey: Record<string, string>;
  pageExplorations: Record<string, PageExplorationRecord>;
  functionalityChecks: FunctionalityCheckRecord[];
  pageHistory: PageExplorationHistoryEntry[];
  decisions: Record<string, DecisionRecord>;
  backtracks: Record<string, BacktrackRecord>;
  history: HistoryEntry[];
  decisionTree: DecisionTree;
  coverage: ExplorationCoverage;
  evidence: Record<string, EvidenceRecord>;
  anomalies: Record<string, AnomalyRecord>;
  frontier: string[];
  cycles: string[][];
}

export interface RecordTransitionInput {
  fromStateId: string;
  action: ExplorationAction;
  afterState: PageState;
}

export interface RecordActionAttemptInput {
  fromStateId: string;
  action: ExplorationAction;
  status: "blocked" | "failed" | "observed";
  reason?: string;
  createdAt?: string;
}

export interface RecordObservedInteractionInput {
  fromStateId: string;
  action: ExplorationAction;
  eventType?: string;
  metadata?: InteractionMetadata;
  createdAt?: string;
}

export interface RecordedTransition {
  edge: TransitionEdge;
  target: StateNode;
  outcome: TransitionEdge["outcome"];
}

export function createExplorationGraph(
  sessionId: string,
  initialState: PageState,
  options: CreateExplorationGraphOptions = {}
): ExplorationGraph {
  const canonical = canonicalizeState(initialState);
  if (!canonical.eligibleForGraph) {
    throw new Error("Cannot create an exploration graph from an unstable initial state");
  }

  const rootStateId = "state_001";
  const rootNodeId = "tree_001";
  const frontierMode = options.frontierMode ?? "decision";
  const root: StateNode = {
    id: rootStateId,
    key: canonical.key,
    canonical,
    sessionId,
    visitCount: 1,
    depth: 0,
    discoveredAt: initialState.capturedAt
  };

  const graph: ExplorationGraph = {
    sessionId,
    canonicalizationVersion: canonical.version,
    frontierMode,
    rootStateId,
    currentPageKey: pageKeyForUrl(initialState.url),
    states: { [rootStateId]: root },
    stateIdsByKey: { [canonical.key]: rootStateId },
    edges: {},
    attempts: {},
    elements: {},
    elementIdsByKey: {},
    interactions: {},
    functionalities: {},
    functionalityIdsByKey: {},
    pageExplorations: {},
    functionalityChecks: [],
    pageHistory: [],
    decisions: {},
    backtracks: {},
    history: [],
    decisionTree: {
      rootNodeId,
      currentNodeId: rootNodeId,
      nodes: {
        [rootNodeId]: {
          id: rootNodeId,
          kind: "root",
          stateId: rootStateId,
          depth: 0,
          childNodeIds: [],
          createdAt: initialState.capturedAt
        }
      }
    },
    coverage: emptyCoverage(),
    evidence: {},
    anomalies: {},
    frontier: [rootStateId],
    cycles: []
  };

  indexStateElements(graph, rootStateId, canonical);
  recordPageObservation(graph, { stateId: rootStateId, pageState: initialState, createdAt: initialState.capturedAt });
  if (frontierMode === "observation") graph.frontier = [];
  refreshCoverage(graph);
  return graph;
}

export function recordTransition(graph: ExplorationGraph, input: RecordTransitionInput): RecordedTransition {
  const source = getState(graph, input.fromStateId);
  const canonical = canonicalizeState(input.afterState);
  if (!canonical.eligibleForGraph) {
    throw new Error("Cannot record an unstable observation as a graph state");
  }

  const edgeId = nextId("edge", graph.edges);
  const attemptId = nextId("attempt", graph.attempts);
  const knownStateId = graph.stateIdsByKey[canonical.key];
  const targetStateId = knownStateId ?? nextId("state", graph.states);
  const outcome: TransitionEdge["outcome"] =
    targetStateId === source.id ? "no_change" : knownStateId ? "known_state" : "new_state";

  const target = knownStateId
    ? getState(graph, knownStateId)
    : createStateNode(graph, targetStateId, canonical, source, edgeId, input.afterState.capturedAt);

  indexStateElements(graph, target.id, canonical);

  const createdAt = input.afterState.capturedAt;
  const status = isObservationAction(input.action) ? "observed" : "executed";
  const attempt: ActionAttempt = {
    id: attemptId,
    fromStateId: source.id,
    action: input.action,
    status,
    outcome,
    toStateId: target.id,
    edgeId,
    createdAt
  };
  const edge: TransitionEdge = {
    id: edgeId,
    attemptId,
    fromStateId: source.id,
    toStateId: target.id,
    action: input.action,
    outcome,
    createdAt
  };

  graph.attempts[attempt.id] = attempt;
  graph.edges[edge.id] = edge;
  const interactionId = nextId("interaction", graph.interactions);
  graph.interactions[interactionId] = {
    id: interactionId,
    sequence: Object.keys(graph.interactions).length + 1,
    kind: status === "observed" ? "observation" : "action",
    fromStateId: source.id,
    toStateId: target.id,
    edgeId: edge.id,
    action: input.action,
    status,
    outcome,
    eventType: input.action.eventType,
    metadata: input.action.interactionMetadata,
    createdAt
  };
  target.visitCount += 1;
  recordPageObservation(graph, {
    stateId: target.id,
    pageState: input.afterState,
    previousStateId: source.id,
    createdAt
  });

  const sourcePath = getStatePath(graph, source.id);
  const cycleStart = sourcePath.indexOf(target.id);
  if (cycleStart >= 0) addCycle(graph, [...sourcePath.slice(cycleStart), target.id]);

  refreshCoverage(graph);
  return { edge, target, outcome };
}

export function recordActionAttempt(graph: ExplorationGraph, input: RecordActionAttemptInput): ActionAttempt {
  const source = getState(graph, input.fromStateId);
  const attempt: ActionAttempt = {
    id: nextId("attempt", graph.attempts),
    fromStateId: source.id,
    action: input.action,
    status: input.status,
    reason: input.reason,
    createdAt: input.createdAt ?? new Date().toISOString()
  };

  graph.attempts[attempt.id] = attempt;
  const interactionId = nextId("interaction", graph.interactions);
  graph.interactions[interactionId] = {
    id: interactionId,
    sequence: Object.keys(graph.interactions).length + 1,
    kind: input.status === "observed" ? "observation" : "action",
    fromStateId: source.id,
    action: input.action,
    status: input.status,
    eventType: input.action.eventType,
    metadata: input.reason || input.action.interactionMetadata
      ? { ...input.action.interactionMetadata, ...(input.reason ? { reason: input.reason } : {}) }
      : undefined,
    createdAt: attempt.createdAt
  };
  refreshCoverage(graph);
  return attempt;
}

export function recordObservedInteraction(graph: ExplorationGraph, input: RecordObservedInteractionInput): InteractionRecord {
  const source = getState(graph, input.fromStateId);
  const interaction: InteractionRecord = {
    id: nextId("interaction", graph.interactions),
    sequence: Object.keys(graph.interactions).length + 1,
    kind: "observation",
    fromStateId: source.id,
    action: input.action,
    status: "observed",
    eventType: input.eventType ?? input.action.eventType,
    metadata: input.metadata,
    createdAt: input.createdAt ?? new Date().toISOString()
  };

  graph.interactions[interaction.id] = interaction;
  refreshCoverage(graph);
  return interaction;
}

export function markStateExplored(graph: ExplorationGraph, stateId: string): void {
  getState(graph, stateId);
  graph.frontier = graph.frontier.filter((frontierStateId) => frontierStateId !== stateId);
  refreshCoverage(graph);
}

export function recordPageObservation(graph: ExplorationGraph, input: RecordPageObservationInput): PageExplorationRecord {
  const state = getState(graph, input.stateId);
  const createdAt = input.createdAt ?? input.pageState.capturedAt;
  const pageKey = pageKeyForUrl(input.pageState.url);
  const previousPageKey = input.previousStateId ? pageKeyForState(graph, input.previousStateId) : undefined;
  const entered = !graph.pageExplorations[pageKey] || previousPageKey !== pageKey;

  if (previousPageKey && previousPageKey !== pageKey) {
    const previous = graph.pageExplorations[previousPageKey];
    if (previous) {
      refreshPageExplorationStatus(graph, previousPageKey, false);
      previous.lastLeftAt = createdAt;
      previous.lastLeftStateId = input.previousStateId;
      appendPageHistory(graph, previous, "left", input.previousStateId ?? state.id, previousPageKey, createdAt);
    }
  }

  let page = graph.pageExplorations[pageKey];
  if (!page) {
    page = {
      pageKey,
      route: pageKey,
      title: input.pageState.title,
      stateIds: [],
      functionalityIds: [],
      verifiedFunctionalityIds: [],
      unverifiedFunctionalityIds: [],
      status: "in_progress",
      visitCount: 0,
      firstSeenAt: createdAt,
      lastSeenAt: createdAt
    };
    graph.pageExplorations[pageKey] = page;
  }

  page.title = input.pageState.title || page.title;
  page.lastSeenAt = createdAt;
  page.status = "in_progress";
  if (entered) {
    page.visitCount += 1;
    page.lastEnteredAt = createdAt;
  }
  if (!page.stateIds.includes(state.id)) page.stateIds.push(state.id);

  for (const derived of deriveFunctionalities(input.pageState)) {
    const functionalityKey = `${pageKey}|${derived.key}`;
    let functionalityId = graph.functionalityIdsByKey[functionalityKey];
    let functionality = functionalityId ? graph.functionalities[functionalityId] : undefined;
    if (!functionality) {
      functionalityId = nextId("functionality", graph.functionalities);
      functionality = {
        id: functionalityId,
        key: functionalityKey,
        pageKey: derived.pageKey,
        route: derived.route,
        kind: derived.kind,
        label: derived.label,
        elementId: derived.elementId,
        domId: derived.domId,
        href: derived.href,
        role: derived.role,
        selector: derived.selector,
        selectorType: derived.selectorType,
        context: derived.context,
        stateIds: [],
        seenCount: 0,
        firstSeenAt: createdAt,
        lastSeenAt: createdAt,
        verificationStatus: "unverified"
      };
      graph.functionalityIdsByKey[functionalityKey] = functionalityId;
      graph.functionalities[functionalityId] = functionality;
    }
    functionality.lastSeenAt = createdAt;
    functionality.seenCount += 1;
    if (!functionality.stateIds.includes(state.id)) functionality.stateIds.push(state.id);
    if (!page.functionalityIds.includes(functionality.id)) page.functionalityIds.push(functionality.id);
  }

  graph.currentPageKey = pageKey;
  refreshPageExplorationStatus(graph, pageKey, true);
  appendPageHistory(graph, page, entered ? "entered" : "updated", state.id, previousPageKey, createdAt);
  refreshCoverage(graph);
  return page;
}

export function recordFunctionalityCheck(graph: ExplorationGraph, input: RecordFunctionalityCheckInput): FunctionalityCheckRecord | undefined {
  const functionality = resolveFunctionality(graph, input);
  if (!functionality) return undefined;
  const createdAt = input.createdAt ?? new Date().toISOString();
  const check: FunctionalityCheckRecord = {
    id: nextId("functionality_check", Object.fromEntries(graph.functionalityChecks.map((item) => [item.id, item]))),
    sequence: graph.functionalityChecks.length + 1,
    functionalityId: functionality.id,
    pageKey: functionality.pageKey,
    stateId: input.stateId,
    status: input.status,
    basis: input.basis,
    decisionId: input.decisionId,
    interactionId: input.interactionId,
    edgeId: input.edgeId,
    note: input.note,
    createdAt
  };
  graph.functionalityChecks.push(check);
  functionality.lastVerificationBasis = input.basis;
  if (input.status === "verified") {
    functionality.verificationStatus = "verified";
    functionality.lastVerifiedAt = createdAt;
    functionality.lastVerifiedDecisionId = input.decisionId;
    functionality.lastVerifiedInteractionId = input.interactionId;
  }
  refreshPageExplorationStatus(graph, functionality.pageKey, graph.currentPageKey === functionality.pageKey);
  refreshCoverage(graph);
  return check;
}

export function refreshPageExplorationStatus(graph: ExplorationGraph, pageKey: string, active: boolean): PageExplorationRecord | undefined {
  const page = graph.pageExplorations[pageKey];
  if (!page) return undefined;
  page.verifiedFunctionalityIds = page.functionalityIds.filter((id) => graph.functionalities[id]?.verificationStatus === "verified");
  page.unverifiedFunctionalityIds = page.functionalityIds.filter((id) => graph.functionalities[id]?.verificationStatus !== "verified");
  page.status = active ? "in_progress" : page.unverifiedFunctionalityIds.length === 0 ? "explored" : "partially_explored";
  return page;
}

export function recordPageCursorMove(graph: ExplorationGraph, fromStateId: string, toStateId: string, createdAt?: string): void {
  const fromPageKey = pageKeyForState(graph, fromStateId);
  const toPageKey = pageKeyForState(graph, toStateId);
  if (fromPageKey === toPageKey) {
    graph.currentPageKey = toPageKey;
    return;
  }

  const timestamp = createdAt ?? new Date().toISOString();
  const previous = graph.pageExplorations[fromPageKey];
  if (previous) {
    refreshPageExplorationStatus(graph, fromPageKey, false);
    previous.lastLeftAt = timestamp;
    previous.lastLeftStateId = fromStateId;
    appendPageHistory(graph, previous, "left", fromStateId, fromPageKey, timestamp);
  }

  const next = graph.pageExplorations[toPageKey];
  if (next) {
    next.visitCount += 1;
    next.lastEnteredAt = timestamp;
    next.lastSeenAt = timestamp;
    next.status = "in_progress";
    appendPageHistory(graph, next, "entered", toStateId, fromPageKey, timestamp);
  }
  graph.currentPageKey = toPageKey;
  refreshCoverage(graph);
}

function resolveFunctionality(graph: ExplorationGraph, input: RecordFunctionalityCheckInput): FunctionalityRecord | undefined {
  if (input.functionalityId) return graph.functionalities[input.functionalityId];
  const pageKey = pageKeyForState(graph, input.stateId);
  const candidates = Object.values(graph.functionalities).filter((item) => item.pageKey === pageKey && item.stateIds.includes(input.stateId));
  if (input.elementId && input.elementId !== "__observed_event__") {
    const exact = candidates.find((item) => item.elementId === input.elementId);
    if (exact) return exact;
  }
  const metadata = input.metadata ?? {};
  const haystack = [input.target, metadata.target, metadata.id ? `#${metadata.id}` : undefined, metadata.label, metadata.accessibleName, metadata.role, metadata.tag]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
  if (!haystack) return undefined;
  return candidates.find((item) =>
    Boolean(item.domId && haystack.includes(`#${item.domId.toLowerCase()}`))
    || Boolean(item.label && String(metadata.label ?? metadata.accessibleName ?? "").toLowerCase() === item.label.toLowerCase())
  ) ?? uniqueStructuralFunctionality(candidates, metadata);
}

function uniqueStructuralFunctionality(
  candidates: FunctionalityRecord[],
  metadata: Record<string, unknown>
): FunctionalityRecord | undefined {
  const role = typeof metadata.role === "string" ? metadata.role.toLowerCase() : undefined;
  const tag = typeof metadata.tag === "string" ? metadata.tag.toLowerCase() : undefined;
  if (!role && !tag) return undefined;
  const matches = candidates.filter((item) => {
    if (role && item.role?.toLowerCase() !== role) return false;
    if (!tag) return true;
    if (item.selectorType !== "css") return false;
    const selector = item.selector.toLowerCase();
    return selector === tag || selector.startsWith(`${tag}#`) || selector.startsWith(`${tag}.`);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

function pageKeyForState(graph: ExplorationGraph, stateId: string): string {
  const state = getState(graph, stateId);
  return pageKeyForUrl(state.canonical.signature.route);
}

function appendPageHistory(
  graph: ExplorationGraph,
  page: PageExplorationRecord,
  type: PageExplorationHistoryEntry["type"],
  stateId: string,
  previousPageKey: string | undefined,
  createdAt: string
): void {
  graph.pageHistory.push({
    id: `page_event_${String(graph.pageHistory.length + 1).padStart(3, "0")}`,
    sequence: graph.pageHistory.length + 1,
    type,
    pageKey: page.pageKey,
    stateId,
    previousPageKey,
    status: page.status,
    functionalityIds: [...page.functionalityIds],
    verifiedFunctionalityIds: [...page.verifiedFunctionalityIds],
    unverifiedFunctionalityIds: [...page.unverifiedFunctionalityIds],
    createdAt
  });
}

export function recordDecision(graph: ExplorationGraph, input: RecordDecisionInput): DecisionRecord {
  const state = getState(graph, input.decisionPointStateId);
  const decisionId = nextId("decision", graph.decisions);
  const createdAt = input.createdAt ?? new Date().toISOString();
  const treeNode = appendTreeNode(graph, {
    kind: "decision",
    stateId: state.id,
    resultingStateId: input.resultingStateId,
    createdAt
  });
  const decision: DecisionRecord = {
    id: decisionId,
    sequence: graph.history.length + 1,
    decisionNodeId: treeNode.id,
    decisionPointStateId: state.id,
    actor: input.actor ?? actorForAction(input.action),
    policy: input.policy ?? input.action.policy,
    rationale: input.rationale ?? input.action.decisionReason,
    selectedAction: input.action,
    alternatives: input.alternatives,
    status: input.status,
    outcome: input.outcome,
    attemptId: input.attemptId,
    edgeId: input.edgeId,
    interactionId: input.interactionId,
    resultingStateId: input.resultingStateId,
    createdAt
  };

  treeNode.decisionId = decision.id;
  graph.decisions[decision.id] = decision;
  appendHistory(graph, {
    id: decision.id,
    type: "decision",
    stateId: state.id,
    resultingStateId: decision.resultingStateId,
    createdAt
  });
  refreshCoverage(graph);
  return decision;
}

export function completeDecision(
  graph: ExplorationGraph,
  decisionId: string,
  outcome: Pick<DecisionRecord, "status" | "outcome" | "attemptId" | "edgeId" | "resultingStateId">
): DecisionRecord {
  const decision = graph.decisions[decisionId];
  if (!decision) throw new Error(`Unknown decision: ${decisionId}`);
  Object.assign(decision, outcome);
  const node = graph.decisionTree.nodes[decision.decisionNodeId];
  if (node) node.resultingStateId = outcome.resultingStateId;
  const history = graph.history.find((entry) => entry.id === decision.id);
  if (history) history.resultingStateId = outcome.resultingStateId;
  refreshCoverage(graph);
  return decision;
}

export function recordObservationHistory(
  graph: ExplorationGraph,
  input: RecordObservationHistoryInput
): HistoryEntry {
  const state = getState(graph, input.stateId);
  const createdAt = input.createdAt ?? new Date().toISOString();
  const treeNode = appendTreeNode(graph, {
    kind: "observation",
    stateId: state.id,
    resultingStateId: input.resultingStateId,
    interactionId: input.interactionId,
    createdAt
  });
  const entry = appendHistory(graph, {
    id: input.interactionId ?? `observation_${String(graph.history.length + 1).padStart(3, "0")}`,
    type: "observation",
    stateId: state.id,
    resultingStateId: input.resultingStateId,
    createdAt
  });
  treeNode.interactionId = input.interactionId;
  refreshCoverage(graph);
  return entry;
}

export function recordBacktrack(graph: ExplorationGraph, input: RecordBacktrackInput): BacktrackRecord {
  const from = getState(graph, input.fromStateId);
  const to = getState(graph, input.toStateId);
  const createdAt = input.createdAt ?? new Date().toISOString();
  const backtrackId = nextId("backtrack", graph.backtracks);
  const treeNode = appendTreeNode(graph, {
    kind: "backtrack",
    stateId: from.id,
    resultingStateId: to.id,
    createdAt
  });
  const backtrack: BacktrackRecord = {
    id: backtrackId,
    sequence: graph.history.length + 1,
    decisionNodeId: treeNode.id,
    fromStateId: from.id,
    toStateId: to.id,
    replayPathStateIds: input.replayPathStateIds,
    replayEdgeIds: input.replayEdgeIds,
    actor: input.actor ?? "system",
    mode: input.mode ?? "logical",
    reason: input.reason,
    createdAt
  };
  treeNode.backtrackId = backtrack.id;
  graph.backtracks[backtrack.id] = backtrack;
  appendHistory(graph, {
    id: backtrack.id,
    type: "backtrack",
    stateId: from.id,
    resultingStateId: to.id,
    createdAt
  });
  refreshCoverage(graph);
  return backtrack;
}

export function refreshCoverage(graph: ExplorationGraph): ExplorationCoverage {
  const observedStateIds = new Set<string>([graph.rootStateId]);
  const executedStateIds = new Set<string>([graph.rootStateId]);
  const observedEdgeIds: string[] = [];
  const executedEdgeIds: string[] = [];

  for (const edge of Object.values(graph.edges)) {
    const observed = isObservationAction(edge.action);
    if (observed) {
      observedEdgeIds.push(edge.id);
      observedStateIds.add(edge.toStateId);
    } else {
      executedEdgeIds.push(edge.id);
      executedStateIds.add(edge.toStateId);
    }
  }

  graph.coverage = {
    discoveredStateIds: Object.keys(graph.states),
    observedStateIds: [...observedStateIds],
    executedStateIds: [...executedStateIds],
    observedEdgeIds,
    executedEdgeIds,
    elementIds: Object.keys(graph.elements),
    interactionIds: Object.keys(graph.interactions),
    decisionIds: Object.keys(graph.decisions),
    backtrackIds: Object.keys(graph.backtracks),
    functionalityIds: Object.keys(graph.functionalities),
    verifiedFunctionalityIds: Object.values(graph.functionalities)
      .filter((functionality) => functionality.verificationStatus === "verified")
      .map((functionality) => functionality.id),
    pageKeys: Object.keys(graph.pageExplorations),
    exploredPageKeys: Object.values(graph.pageExplorations)
      .filter((page) => page.status === "explored")
      .map((page) => page.pageKey),
    routeKeys: [...new Set(Object.values(graph.states).map((state) => state.canonical.signature.route))],
    frontierStateIds: [...graph.frontier],
    repeatedStateVisits: Object.values(graph.states).reduce((total, state) => total + Math.max(0, state.visitCount - 1), 0),
    noChangeEdges: Object.values(graph.edges).filter((edge) => edge.outcome === "no_change").length,
    blockedAttempts: Object.values(graph.attempts).filter((attempt) => attempt.status === "blocked").length,
    failedAttempts: Object.values(graph.attempts).filter((attempt) => attempt.status === "failed").length,
    observationCount: graph.history.filter((entry) => entry.type === "observation").length,
    decisionCount: Object.keys(graph.decisions).length,
    backtrackCount: Object.keys(graph.backtracks).length,
    functionalityCheckCount: graph.functionalityChecks.length
  };
  return graph.coverage;
}

export function getStatePath(graph: ExplorationGraph, stateId: string): string[] {
  getState(graph, stateId);
  const path: string[] = [];
  const visited = new Set<string>();
  let currentStateId: string | undefined = stateId;

  while (currentStateId) {
    if (visited.has(currentStateId)) {
      throw new Error(`Cycle detected in predecessor chain at state ${currentStateId}`);
    }
    visited.add(currentStateId);
    path.push(currentStateId);
    currentStateId = graph.states[currentStateId]?.predecessorStateId;
  }

  path.reverse();
  if (path[0] !== graph.rootStateId) {
    throw new Error(`State ${stateId} does not connect to graph root ${graph.rootStateId}`);
  }
  return path;
}

function createStateNode(
  graph: ExplorationGraph,
  stateId: string,
  canonical: CanonicalState,
  source: StateNode,
  predecessorEdgeId: string,
  discoveredAt: string
): StateNode {
  const target: StateNode = {
    id: stateId,
    key: canonical.key,
    canonical,
    sessionId: graph.sessionId,
    visitCount: 0,
    depth: source.depth + 1,
    predecessorStateId: source.id,
    predecessorEdgeId,
    discoveredAt
  };

  graph.states[target.id] = target;
  graph.stateIdsByKey[target.key] = target.id;
  if (graph.frontierMode === "decision" && !graph.frontier.includes(target.id)) graph.frontier.push(target.id);
  return target;
}

function indexStateElements(graph: ExplorationGraph, stateId: string, canonical: CanonicalState): void {
  for (const signature of canonical.signature.elements) {
    const key = hashString(JSON.stringify(signature));
    const existingId = graph.elementIdsByKey[key];
    if (existingId) {
      const memory = graph.elements[existingId];
      memory.lastSeenStateId = stateId;
      memory.seenCount += 1;
      if (!memory.stateIds.includes(stateId)) memory.stateIds.push(stateId);
      continue;
    }

    const id = nextId("element", graph.elements);
    graph.elementIdsByKey[key] = id;
    graph.elements[id] = {
      id,
      key,
      signature,
      firstSeenStateId: stateId,
      lastSeenStateId: stateId,
      seenCount: 1,
      stateIds: [stateId]
    };
  }
}

function isObservationAction(action: ExplorationAction): boolean {
  return action.actionType === "observation" || action.origin === "manual" || action.origin === "passive";
}

function getState(graph: ExplorationGraph, stateId: string): StateNode {
  const state = graph.states[stateId];
  if (!state) throw new Error(`Unknown graph state: ${stateId}`);
  return state;
}

function emptyCoverage(): ExplorationCoverage {
  return {
    discoveredStateIds: [],
    observedStateIds: [],
    executedStateIds: [],
    observedEdgeIds: [],
    executedEdgeIds: [],
    elementIds: [],
    interactionIds: [],
    decisionIds: [],
    backtrackIds: [],
    functionalityIds: [],
    verifiedFunctionalityIds: [],
    pageKeys: [],
    exploredPageKeys: [],
    routeKeys: [],
    frontierStateIds: [],
    repeatedStateVisits: 0,
    noChangeEdges: 0,
    blockedAttempts: 0,
    failedAttempts: 0,
    observationCount: 0,
    decisionCount: 0,
    backtrackCount: 0,
    functionalityCheckCount: 0
  };
}

function appendHistory(graph: ExplorationGraph, input: Omit<HistoryEntry, "sequence">): HistoryEntry {
  const entry: HistoryEntry = {
    ...input,
    sequence: graph.history.length + 1
  };
  graph.history.push(entry);
  return entry;
}

function appendTreeNode(
  graph: ExplorationGraph,
  input: Pick<DecisionTreeNode, "kind" | "stateId" | "resultingStateId" | "interactionId" | "createdAt">
): DecisionTreeNode {
  const parent = graph.decisionTree.nodes[graph.decisionTree.currentNodeId];
  if (!parent) throw new Error(`Unknown current decision tree node: ${graph.decisionTree.currentNodeId}`);
  const id = nextId("tree", graph.decisionTree.nodes);
  const node: DecisionTreeNode = {
    id,
    parentId: parent.id,
    kind: input.kind,
    stateId: input.stateId,
    resultingStateId: input.resultingStateId,
    interactionId: input.interactionId,
    depth: parent.depth + 1,
    childNodeIds: [],
    createdAt: input.createdAt ?? new Date().toISOString()
  };
  graph.decisionTree.nodes[id] = node;
  parent.childNodeIds.push(id);
  graph.decisionTree.currentNodeId = id;
  return node;
}

function actorForAction(action: ExplorationAction): DecisionActor {
  if (action.origin === "manual") return "human";
  if (action.origin === "automated") return "policy";
  return "system";
}

function nextId(prefix: string, collection: Record<string, unknown>): string {
  return `${prefix}_${String(Object.keys(collection).length + 1).padStart(3, "0")}`;
}

function addCycle(graph: ExplorationGraph, cycle: string[]): void {
  if (!graph.cycles.some((existing) => JSON.stringify(existing) === JSON.stringify(cycle))) {
    graph.cycles.push(cycle);
  }
}
