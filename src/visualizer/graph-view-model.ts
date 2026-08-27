import type {
  ActionAttempt,
  ActionOrigin,
  ExplorationAction,
  ExplorationGraph,
  BacktrackRecord,
  DecisionRecord,
  FunctionalityCheckRecord,
  FunctionalityRecord,
  PageExplorationRecord,
  HistoryEntry,
  InteractionRecord,
  StateNode,
  TransitionEdge
} from "../core/exploration-graph.js";
import type { CanonicalElement } from "../core/state-abstraction.js";
import type { InteractionMetadata } from "../core/types.js";

export type GraphViewOrigin = ActionOrigin;
export type GraphViewOutcome = TransitionEdge["outcome"];
export type GraphViewStatus = ActionAttempt["status"];

export interface GraphViewElement {
  id: string;
  tag: string;
  role: string;
  label: string;
  text: string;
  accessibleName: string;
  context: string;
  visible: boolean;
  clickable: boolean;
  editable: boolean;
  enabled: boolean;
  state: CanonicalElement["state"];
}

export interface GraphViewNode {
  id: string;
  label: string;
  title: string;
  route: string;
  depth: number;
  visitCount: number;
  elementCount: number;
  incomingCount: number;
  outgoingCount: number;
  isRoot: boolean;
  isFrontier: boolean;
  elements: GraphViewElement[];
}

export interface GraphViewLink {
  id: string;
  attemptId: string;
  decisionId?: string;
  sourceId: string;
  targetId: string;
  label: string;
  origin: GraphViewOrigin;
  outcome: GraphViewOutcome;
  status: GraphViewStatus;
  actionType: string;
  eventType?: string;
  selector: string;
  selectorType: ExplorationAction["selectorType"];
  risk: ExplorationAction["risk"];
  decisionReason?: string;
  policy?: string;
  metadata?: InteractionMetadata;
  createdAt: string;
}

export interface GraphViewAttempt {
  id: string;
  fromStateId: string;
  toStateId?: string;
  edgeId?: string;
  decisionId?: string;
  label: string;
  origin: GraphViewOrigin;
  status: GraphViewStatus;
  outcome?: GraphViewOutcome;
  actionType: string;
  selector: string;
  selectorType: ExplorationAction["selectorType"];
  risk: ExplorationAction["risk"];
  reason?: string;
  eventType?: string;
  createdAt: string;
}

export interface GraphViewInteraction {
  id: string;
  sequence: number;
  kind: InteractionRecord["kind"];
  fromStateId: string;
  toStateId?: string;
  edgeId?: string;
  decisionId?: string;
  label: string;
  origin: GraphViewOrigin;
  status: GraphViewStatus;
  outcome?: GraphViewOutcome;
  eventType?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface GraphViewDecision {
  id: string;
  sequence: number;
  decisionNodeId: string;
  decisionPointStateId: string;
  actor: DecisionRecord["actor"];
  policy?: string;
  rationale?: string;
  label: string;
  status: DecisionRecord["status"];
  outcome?: GraphViewOutcome;
  attemptId?: string;
  edgeId?: string;
  interactionId?: string;
  resultingStateId?: string;
  alternativeCount: number;
  selectedAlternativeCount: number;
  alternatives?: DecisionRecord["alternatives"];
  createdAt: string;
}

export interface GraphViewBacktrack {
  id: string;
  sequence: number;
  decisionNodeId: string;
  fromStateId: string;
  toStateId: string;
  replayPathStateIds: string[];
  replayEdgeIds: string[];
  actor: BacktrackRecord["actor"];
  mode: BacktrackRecord["mode"];
  reason: string;
  createdAt: string;
}

export interface GraphViewHistoryEntry extends HistoryEntry {}
export interface GraphViewFunctionality extends FunctionalityRecord {}
export interface GraphViewPage extends PageExplorationRecord {}
export interface GraphViewFunctionalityCheck extends FunctionalityCheckRecord {}

export interface GraphViewCounts {
  states: number;
  transitions: number;
  attempts: number;
  elements: number;
  interactions: number;
  functionalities: number;
  verifiedFunctionalities: number;
  pages: number;
  cycles: number;
  frontier: number;
}

export interface GraphViewModel {
  sessionId: string;
  canonicalizationVersion: string;
  rootStateId: string;
  nodes: GraphViewNode[];
  links: GraphViewLink[];
  attempts: GraphViewAttempt[];
  interactions: GraphViewInteraction[];
  functionalities: GraphViewFunctionality[];
  pageExplorations: GraphViewPage[];
  functionalityChecks: GraphViewFunctionalityCheck[];
  pageHistory: ExplorationGraph["pageHistory"];
  decisions: GraphViewDecision[];
  backtracks: GraphViewBacktrack[];
  history: GraphViewHistoryEntry[];
  decisionTree: ExplorationGraph["decisionTree"];
  coverage: ExplorationGraph["coverage"];
  counts: GraphViewCounts;
}

export function buildGraphViewModel(graph: ExplorationGraph): GraphViewModel {
  const links = Object.values(graph.edges)
    .map((edge) => toViewLink(graph, edge))
    .sort(compareByCreatedAtThenId);
  const incomingCounts = countEndpoints(links, "targetId");
  const outgoingCounts = countEndpoints(links, "sourceId");
  const nodes = Object.values(graph.states)
    .map((state) => toViewNode(graph, state, incomingCounts[state.id] ?? 0, outgoingCounts[state.id] ?? 0))
    .sort((left, right) => left.depth - right.depth || left.id.localeCompare(right.id));

  const attempts = Object.values(graph.attempts)
    .map(toViewAttempt)
    .sort(compareByCreatedAtThenId);
  const interactions = Object.values(graph.interactions)
    .map(toViewInteraction)
    .sort((left, right) => left.sequence - right.sequence || compareByCreatedAtThenId(left, right));
  const decisions = Object.values(graph.decisions ?? {})
    .map(toViewDecision)
    .sort((left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id));
  const backtracks = Object.values(graph.backtracks ?? {})
    .map(toViewBacktrack)
    .sort((left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id));
  const history = [...(graph.history ?? [])].sort((left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id));
  const functionalities = Object.values(graph.functionalities ?? {})
    .map((functionality) => ({ ...functionality, stateIds: [...functionality.stateIds] }))
    .sort((left, right) => left.pageKey.localeCompare(right.pageKey) || left.id.localeCompare(right.id));
  const pageExplorations = Object.values(graph.pageExplorations ?? {})
    .map((page) => ({
      ...page,
      stateIds: [...page.stateIds],
      functionalityIds: [...page.functionalityIds],
      verifiedFunctionalityIds: [...page.verifiedFunctionalityIds],
      unverifiedFunctionalityIds: [...page.unverifiedFunctionalityIds]
    }))
    .sort((left, right) => left.pageKey.localeCompare(right.pageKey));
  const functionalityChecks = [...(graph.functionalityChecks ?? [])]
    .sort((left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id));
  const decisionTree = graph.decisionTree ?? legacyDecisionTree(graph);
  const coverage = graph.coverage ?? legacyCoverage(graph, decisions, backtracks, history);

  return {
    sessionId: graph.sessionId,
    canonicalizationVersion: graph.canonicalizationVersion,
    rootStateId: graph.rootStateId,
    nodes,
    links,
    attempts,
    interactions,
    functionalities,
    pageExplorations,
    functionalityChecks,
    pageHistory: [...(graph.pageHistory ?? [])],
    decisions,
    backtracks,
    history,
    decisionTree,
    coverage,
    counts: {
      states: nodes.length,
      transitions: links.length,
      attempts: attempts.length,
      elements: Object.keys(graph.elements).length,
      interactions: interactions.length,
      functionalities: functionalities.length,
      verifiedFunctionalities: functionalities.filter((item) => item.verificationStatus === "verified").length,
      pages: pageExplorations.length,
      cycles: graph.cycles.length,
      frontier: graph.frontier.length
    }
  };
}

function legacyDecisionTree(graph: ExplorationGraph): ExplorationGraph["decisionTree"] {
  const rootState = graph.states[graph.rootStateId];
  const rootNodeId = "tree_001";
  return {
    rootNodeId,
    currentNodeId: rootNodeId,
    nodes: {
      [rootNodeId]: {
        id: rootNodeId,
        kind: "root",
        stateId: graph.rootStateId,
        depth: 0,
        childNodeIds: [],
        createdAt: rootState?.discoveredAt ?? new Date(0).toISOString()
      }
    }
  };
}

function legacyCoverage(
  graph: ExplorationGraph,
  decisions: GraphViewDecision[],
  backtracks: GraphViewBacktrack[],
  history: GraphViewHistoryEntry[]
): ExplorationGraph["coverage"] {
  const observedStateIds = new Set<string>([graph.rootStateId]);
  const executedStateIds = new Set<string>([graph.rootStateId]);
  const observedEdgeIds: string[] = [];
  const executedEdgeIds: string[] = [];
  for (const edge of Object.values(graph.edges)) {
    const observed = edge.action.actionType === "observation" || edge.action.origin === "manual" || edge.action.origin === "passive";
    if (observed) {
      observedEdgeIds.push(edge.id);
      observedStateIds.add(edge.toStateId);
    } else {
      executedEdgeIds.push(edge.id);
      executedStateIds.add(edge.toStateId);
    }
  }
  return {
    discoveredStateIds: Object.keys(graph.states),
    observedStateIds: [...observedStateIds],
    executedStateIds: [...executedStateIds],
    observedEdgeIds,
    executedEdgeIds,
    elementIds: Object.keys(graph.elements),
    interactionIds: Object.keys(graph.interactions),
    decisionIds: decisions.map((decision) => decision.id),
    backtrackIds: backtracks.map((backtrack) => backtrack.id),
    functionalityIds: [],
    verifiedFunctionalityIds: [],
    pageKeys: [],
    exploredPageKeys: [],
    routeKeys: [...new Set(Object.values(graph.states).map((state) => state.canonical.signature.route))],
    frontierStateIds: [...graph.frontier],
    repeatedStateVisits: Object.values(graph.states).reduce((total, state) => total + Math.max(0, state.visitCount - 1), 0),
    noChangeEdges: Object.values(graph.edges).filter((edge) => edge.outcome === "no_change").length,
    blockedAttempts: Object.values(graph.attempts).filter((attempt) => attempt.status === "blocked").length,
    failedAttempts: Object.values(graph.attempts).filter((attempt) => attempt.status === "failed").length,
    observationCount: history.filter((entry) => entry.type === "observation").length,
    decisionCount: decisions.length,
    backtrackCount: backtracks.length,
    functionalityCheckCount: 0
  };
}

function toViewNode(graph: ExplorationGraph, state: StateNode, incomingCount: number, outgoingCount: number): GraphViewNode {
  return {
    id: state.id,
    label: stateLabel(state.id),
    title: state.canonical.signature.title || state.canonical.signature.route || state.id,
    route: state.canonical.signature.route,
    depth: state.depth,
    visitCount: state.visitCount,
    elementCount: state.canonical.signature.elements.length,
    incomingCount,
    outgoingCount,
    isRoot: state.id === graph.rootStateId,
    isFrontier: graph.frontier.includes(state.id),
    elements: state.canonical.signature.elements.map((signature, index) => toViewElement(state.id, signature, index))
  };
}

function toViewElement(stateId: string, signature: CanonicalElement, index: number): GraphViewElement {
  return {
    id: `${stateId}-element-${index + 1}`,
    tag: signature.tag,
    role: signature.role,
    label: signature.accessibleName || signature.text || signature.role || signature.tag,
    text: signature.text,
    accessibleName: signature.accessibleName,
    context: signature.context,
    visible: signature.visible,
    clickable: signature.clickable,
    editable: signature.editable,
    enabled: signature.enabled,
    state: signature.state
  };
}

function toViewLink(graph: ExplorationGraph, edge: TransitionEdge): GraphViewLink {
  const action = edge.action;
  const attempt = graph.attempts[edge.attemptId];
  const origin = resolveOrigin(action);
  return {
    id: edge.id,
    attemptId: edge.attemptId,
    decisionId: edge.decisionId,
    sourceId: edge.fromStateId,
    targetId: edge.toStateId,
    label: actionLabel(action),
    origin,
    outcome: edge.outcome,
    status: attempt?.status ?? (origin === "automated" ? "executed" : "observed"),
    actionType: action.actionType ?? "action",
    eventType: action.eventType,
    selector: action.selector,
    selectorType: action.selectorType,
    risk: action.risk,
    decisionReason: action.decisionReason,
    policy: action.policy,
    metadata: action.interactionMetadata,
    createdAt: edge.createdAt
  };
}

function toViewAttempt(attempt: ActionAttempt): GraphViewAttempt {
  return {
    id: attempt.id,
    fromStateId: attempt.fromStateId,
    toStateId: attempt.toStateId,
    edgeId: attempt.edgeId,
    decisionId: attempt.decisionId,
    label: actionLabel(attempt.action),
    origin: resolveOrigin(attempt.action),
    status: attempt.status,
    outcome: attempt.outcome,
    actionType: attempt.action.actionType ?? "action",
    selector: attempt.action.selector,
    selectorType: attempt.action.selectorType,
    risk: attempt.action.risk,
    reason: attempt.reason,
    eventType: attempt.action.eventType,
    createdAt: attempt.createdAt
  };
}

function toViewInteraction(interaction: InteractionRecord): GraphViewInteraction {
  return {
    id: interaction.id,
    sequence: interaction.sequence ?? 0,
    kind: interaction.kind,
    fromStateId: interaction.fromStateId,
    toStateId: interaction.toStateId,
    edgeId: interaction.edgeId,
    decisionId: interaction.decisionId,
    label: actionLabel(interaction.action),
    origin: resolveOrigin(interaction.action),
    status: interaction.status,
    outcome: interaction.outcome,
    eventType: interaction.eventType,
    metadata: interaction.metadata,
    createdAt: interaction.createdAt
  };
}

function toViewDecision(decision: DecisionRecord): GraphViewDecision {
  return {
    id: decision.id,
    sequence: decision.sequence,
    decisionNodeId: decision.decisionNodeId,
    decisionPointStateId: decision.decisionPointStateId,
    actor: decision.actor,
    policy: decision.policy,
    rationale: decision.rationale,
    label: actionLabel(decision.selectedAction),
    status: decision.status,
    outcome: decision.outcome,
    attemptId: decision.attemptId,
    edgeId: decision.edgeId,
    interactionId: decision.interactionId,
    resultingStateId: decision.resultingStateId,
    alternativeCount: decision.alternatives?.length ?? 0,
    selectedAlternativeCount: decision.alternatives?.filter((alternative) => alternative.selection === "selected").length ?? 0,
    alternatives: decision.alternatives,
    createdAt: decision.createdAt
  };
}

function toViewBacktrack(backtrack: BacktrackRecord): GraphViewBacktrack {
  return {
    id: backtrack.id,
    sequence: backtrack.sequence,
    decisionNodeId: backtrack.decisionNodeId,
    fromStateId: backtrack.fromStateId,
    toStateId: backtrack.toStateId,
    replayPathStateIds: backtrack.replayPathStateIds,
    replayEdgeIds: backtrack.replayEdgeIds,
    actor: backtrack.actor,
    mode: backtrack.mode,
    reason: backtrack.reason,
    createdAt: backtrack.createdAt
  };
}

function resolveOrigin(action: ExplorationAction): GraphViewOrigin {
  if (action.origin) return action.origin;
  return action.actionType === "observation" ? "passive" : "automated";
}

function actionLabel(action: ExplorationAction): string {
  return action.label || action.eventType || action.actionType || "transition";
}

function stateLabel(id: string): string {
  const match = id.match(/_(\d+)$/);
  if (!match) return id;
  return `S${Math.max(0, Number(match[1]) - 1)}`;
}

function countEndpoints(links: GraphViewLink[], endpoint: "sourceId" | "targetId"): Record<string, number> {
  return links.reduce<Record<string, number>>((counts, link) => {
    counts[link[endpoint]] = (counts[link[endpoint]] ?? 0) + 1;
    return counts;
  }, {});
}

function compareByCreatedAtThenId(left: { createdAt: string; id: string }, right: { createdAt: string; id: string }): number {
  return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
}
