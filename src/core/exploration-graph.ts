import { canonicalizeState, type CanonicalState } from "./state-abstraction.js";
import type { PageState } from "./types.js";

export interface ExplorationAction {
  elementId: string;
  label: string;
  selector: string;
  selectorType: "css" | "xpath";
  risk: "low" | "medium";
  actionType?: string;
  decisionReason?: string;
  policy?: string;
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
  status: "blocked" | "executed" | "failed";
  outcome?: TransitionEdge["outcome"];
  toStateId?: string;
  edgeId?: string;
  reason?: string;
  createdAt: string;
}

export interface ExplorationGraph {
  sessionId: string;
  canonicalizationVersion: string;
  rootStateId: string;
  states: Record<string, StateNode>;
  stateIdsByKey: Record<string, string>;
  edges: Record<string, TransitionEdge>;
  attempts: Record<string, ActionAttempt>;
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
  status: "blocked" | "failed";
  reason?: string;
  createdAt?: string;
}

export interface RecordedTransition {
  edge: TransitionEdge;
  target: StateNode;
  outcome: TransitionEdge["outcome"];
}

export function createExplorationGraph(sessionId: string, initialState: PageState): ExplorationGraph {
  const canonical = canonicalizeState(initialState);
  if (!canonical.eligibleForGraph) {
    throw new Error("Cannot create an exploration graph from an unstable initial state");
  }

  const rootStateId = "state_001";
  const root: StateNode = {
    id: rootStateId,
    key: canonical.key,
    canonical,
    sessionId,
    visitCount: 1,
    depth: 0,
    discoveredAt: initialState.capturedAt
  };

  return {
    sessionId,
    canonicalizationVersion: canonical.version,
    rootStateId,
    states: { [rootStateId]: root },
    stateIdsByKey: { [canonical.key]: rootStateId },
    edges: {},
    attempts: {},
    frontier: [rootStateId],
    cycles: []
  };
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

  const createdAt = input.afterState.capturedAt;
  const attempt: ActionAttempt = {
    id: attemptId,
    fromStateId: source.id,
    action: input.action,
    status: "executed",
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
  target.visitCount += 1;

  const sourcePath = getStatePath(graph, source.id);
  const cycleStart = sourcePath.indexOf(target.id);
  if (cycleStart >= 0) addCycle(graph, [...sourcePath.slice(cycleStart), target.id]);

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
  return attempt;
}

export function markStateExplored(graph: ExplorationGraph, stateId: string): void {
  getState(graph, stateId);
  graph.frontier = graph.frontier.filter((frontierStateId) => frontierStateId !== stateId);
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
  if (!graph.frontier.includes(target.id)) graph.frontier.push(target.id);
  return target;
}

function getState(graph: ExplorationGraph, stateId: string): StateNode {
  const state = graph.states[stateId];
  if (!state) throw new Error(`Unknown graph state: ${stateId}`);
  return state;
}

function nextId(prefix: string, collection: Record<string, unknown>): string {
  return `${prefix}_${String(Object.keys(collection).length + 1).padStart(3, "0")}`;
}

function addCycle(graph: ExplorationGraph, cycle: string[]): void {
  if (!graph.cycles.some((existing) => JSON.stringify(existing) === JSON.stringify(cycle))) {
    graph.cycles.push(cycle);
  }
}
