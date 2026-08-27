import {
  completeDecision,
  createExplorationGraph,
  recordActionAttempt,
  recordBacktrack,
  recordDecision,
  recordFunctionalityCheck,
  recordObservationHistory,
  recordObservedInteraction,
  recordPageCursorMove,
  recordTransition,
  type ActionAttempt,
  type ActionOrigin,
  type BacktrackRecord,
  type CreateExplorationGraphOptions,
  type DecisionInput,
  type ExplorationAction,
  type ExplorationGraph,
  type InteractionRecord,
  type RecordActionAttemptInput,
  type RecordedTransition
} from "./exploration-graph.js";
import type { InteractionMetadata, PageState } from "./types.js";

export interface ObservationInput {
  trigger: string;
  origin: Extract<ActionOrigin, "manual" | "passive">;
  eventType?: string;
  metadata?: InteractionMetadata;
  createdAt?: string;
}

export interface RecordObservedEventInput {
  trigger: string;
  origin: Extract<ActionOrigin, "manual" | "passive">;
  eventType?: string;
  metadata?: InteractionMetadata;
  createdAt?: string;
}

export interface BacktrackOptions {
  actor?: "human" | "policy" | "system";
  mode?: "logical" | "browser";
  reason: string;
  createdAt?: string;
}

export interface GraphSessionApi {
  readonly graph: ExplorationGraph;
  readonly currentStateId: string;
  transition(afterState: PageState, action: ExplorationAction, decision?: DecisionInput): RecordedTransition;
  observe(afterState: PageState, input: ObservationInput): RecordedTransition;
  recordAttempt(input: RecordActionAttemptInput, decision?: DecisionInput): ActionAttempt;
  recordEvent(input: RecordObservedEventInput): InteractionRecord;
  backtrackTo(stateId: string, options: BacktrackOptions): BacktrackRecord;
}

export class GraphSession implements GraphSessionApi {
  readonly graph: ExplorationGraph;
  private activeStateId: string;
  private pendingManualDecisionId?: string;

  constructor(sessionId: string, initialState: PageState, options: CreateExplorationGraphOptions = {}) {
    this.graph = createExplorationGraph(sessionId, initialState, options);
    this.activeStateId = this.graph.rootStateId;
  }

  get currentStateId(): string {
    return this.activeStateId;
  }

  transition(afterState: PageState, action: ExplorationAction, decision?: DecisionInput): RecordedTransition {
    const fromStateId = this.activeStateId;
    const functionalityCheck = recordFunctionalityCheck(this.graph, {
      stateId: fromStateId,
      elementId: action.elementId,
      status: "verified",
      basis: action.origin === "manual" ? "interaction_observed" : "action_executed",
      createdAt: afterState.capturedAt
    });
    const result = recordTransition(this.graph, {
      fromStateId,
      action,
      afterState
    });
    const decisionRecord = recordDecision(this.graph, {
      decisionPointStateId: fromStateId,
      action,
      status: action.origin === "manual" || action.origin === "passive" ? "observed" : "selected",
      actor: decision?.actor,
      policy: decision?.policy,
      rationale: decision?.rationale,
      alternatives: decision?.alternatives,
      attemptId: result.edge.attemptId,
      edgeId: result.edge.id,
      outcome: result.outcome,
      resultingStateId: result.target.id,
      createdAt: afterState.capturedAt
    });
    const transitionInteraction = findInteractionForEdge(this.graph, result.edge.id);
    linkDecision(this.graph, decisionRecord.id, result.edge.id, result.edge.attemptId, transitionInteraction?.id);
    if (functionalityCheck) {
      functionalityCheck.decisionId = decisionRecord.id;
      functionalityCheck.edgeId = result.edge.id;
      functionalityCheck.interactionId = transitionInteraction?.id;
    }
    this.activeStateId = result.target.id;
    return result;
  }

  observe(afterState: PageState, input: ObservationInput): RecordedTransition {
    const fromStateId = this.activeStateId;
    const action = observationAction(input);
    const result = recordTransition(this.graph, {
      fromStateId,
      action,
      afterState
    });
    const transitionInteraction = findInteractionForEdge(this.graph, result.edge.id);

    if (input.origin === "manual" && this.pendingManualDecisionId) {
      completeDecision(this.graph, this.pendingManualDecisionId, {
        status: "observed",
        outcome: result.outcome,
        attemptId: result.edge.attemptId,
        edgeId: result.edge.id,
        resultingStateId: result.target.id
      });
      linkDecision(this.graph, this.pendingManualDecisionId, result.edge.id, result.edge.attemptId, transitionInteraction?.id);
      this.pendingManualDecisionId = undefined;
    } else if (input.origin === "manual") {
      const decision = recordDecision(this.graph, {
        decisionPointStateId: fromStateId,
        action,
        status: "observed",
        actor: "human",
        policy: "manual-observation-v1",
        rationale: "A human-triggered state change was observed without automated execution.",
        attemptId: result.edge.attemptId,
        edgeId: result.edge.id,
        outcome: result.outcome,
        resultingStateId: result.target.id,
        createdAt: afterState.capturedAt
      });
      linkDecision(this.graph, decision.id, result.edge.id, result.edge.attemptId, transitionInteraction?.id);
    }

    if (input.eventType === "popstate") {
      recordBacktrack(this.graph, {
        fromStateId,
        toStateId: result.target.id,
        replayPathStateIds: getReplayPath(this.graph, result.target.id),
        replayEdgeIds: getReplayPath(this.graph, result.target.id)
          .slice(1)
          .map((pathStateId) => this.graph.states[pathStateId]?.predecessorEdgeId)
          .filter((edgeId): edgeId is string => Boolean(edgeId)),
        actor: "system",
        mode: "browser",
        reason: "A browser history popstate was observed while capturing the session.",
        createdAt: afterState.capturedAt
      });
    }

    recordObservationHistory(this.graph, {
      stateId: fromStateId,
      action,
      interactionId: transitionInteraction?.id,
      resultingStateId: result.target.id,
      createdAt: afterState.capturedAt
    });
    this.activeStateId = result.target.id;
    return result;
  }

  recordAttempt(input: RecordActionAttemptInput, decision?: DecisionInput): ActionAttempt {
    const attempt = recordActionAttempt(this.graph, input);
    const interaction = findInteractionForAttempt(this.graph, attempt.id);
    const functionalityCheck = recordFunctionalityCheck(this.graph, {
      stateId: input.fromStateId,
      elementId: input.action.elementId,
      status: "unverified",
      basis: input.status === "blocked" ? "blocked" : "failed",
      interactionId: interaction?.id,
      note: input.reason,
      createdAt: attempt.createdAt
    });
    const decisionRecord = recordDecision(this.graph, {
      decisionPointStateId: input.fromStateId,
      action: input.action,
      status: input.status,
      actor: decision?.actor,
      policy: decision?.policy,
      rationale: decision?.rationale,
      alternatives: decision?.alternatives,
      attemptId: attempt.id,
      interactionId: interaction?.id,
      createdAt: attempt.createdAt
    });
    attempt.decisionId = decisionRecord.id;
    if (interaction) interaction.decisionId = decisionRecord.id;
    if (functionalityCheck) functionalityCheck.decisionId = decisionRecord.id;
    return attempt;
  }

  recordEvent(input: RecordObservedEventInput): InteractionRecord {
    const action = eventAction(input);
    const interaction = recordObservedInteraction(this.graph, {
      fromStateId: this.activeStateId,
      action,
      eventType: input.eventType,
      metadata: input.metadata,
      createdAt: input.createdAt
    });

    if (input.origin === "manual" && isDecisionEvent(input.eventType)) {
      const decision = recordDecision(this.graph, {
        decisionPointStateId: this.activeStateId,
        action,
        status: "observed",
        actor: "human",
        interactionId: interaction.id,
        createdAt: input.createdAt
      });
      interaction.decisionId = decision.id;
      this.pendingManualDecisionId = decision.id;
      recordFunctionalityCheck(this.graph, {
        stateId: this.activeStateId,
        target: typeof input.metadata?.target === "string" ? input.metadata.target : undefined,
        metadata: input.metadata,
        status: "verified",
        basis: "interaction_observed",
        decisionId: decision.id,
        interactionId: interaction.id,
        createdAt: input.createdAt
      });
    } else {
      recordObservationHistory(this.graph, {
        stateId: this.activeStateId,
        action,
        interactionId: interaction.id,
        createdAt: input.createdAt
      });
    }

    return interaction;
  }

  backtrackTo(stateId: string, options: BacktrackOptions): BacktrackRecord {
    const fromStateId = this.activeStateId;
    const replayPathStateIds = getReplayPath(this.graph, stateId);
    const replayEdgeIds = replayPathStateIds
      .slice(1)
      .map((pathStateId) => this.graph.states[pathStateId]?.predecessorEdgeId)
      .filter((edgeId): edgeId is string => Boolean(edgeId));
    const backtrack = recordBacktrack(this.graph, {
      fromStateId,
      toStateId: stateId,
      replayPathStateIds,
      replayEdgeIds,
      actor: options.actor,
      mode: options.mode,
      reason: options.reason,
      createdAt: options.createdAt
    });
    recordPageCursorMove(this.graph, fromStateId, stateId, options.createdAt);
    this.activeStateId = stateId;
    this.pendingManualDecisionId = undefined;
    return backtrack;
  }
}

export function createGraphSession(
  sessionId: string,
  initialState: PageState,
  options: CreateExplorationGraphOptions = {}
): GraphSession {
  return new GraphSession(sessionId, initialState, options);
}

function observationAction(input: ObservationInput | RecordObservedEventInput): ExplorationAction {
  return {
    elementId: "__observed_event__",
    label: input.trigger,
    selector: "",
    selectorType: "css",
    risk: "low",
    actionType: "observation",
    decisionReason: "Observed externally; no browser action execution is claimed.",
    policy: `${input.origin}-observation-v1`,
    origin: input.origin,
    eventType: input.eventType
  };
}

function eventAction(input: RecordObservedEventInput): ExplorationAction {
  const eventType = input.eventType ?? "observation";
  return {
    elementId: "__observed_event__",
    label: input.trigger,
    selector: typeof input.metadata?.target === "string" ? input.metadata.target : "",
    selectorType: "css",
    risk: "low",
    actionType: eventType,
    decisionReason: "Observed externally; no browser action execution is claimed.",
    policy: `${input.origin}-observation-v1`,
    origin: input.origin,
    eventType
  };
}

function isDecisionEvent(eventType?: string): boolean {
  return ["click", "dblclick", "contextmenu", "beforeinput", "input", "change", "submit", "keydown"].includes(eventType ?? "");
}

function linkDecision(
  graph: ExplorationGraph,
  decisionId: string,
  edgeId?: string,
  attemptId?: string,
  interactionId?: string
): void {
  if (edgeId && graph.edges[edgeId]) graph.edges[edgeId].decisionId = decisionId;
  if (attemptId && graph.attempts[attemptId]) graph.attempts[attemptId].decisionId = decisionId;
  if (interactionId && graph.interactions[interactionId]) graph.interactions[interactionId].decisionId = decisionId;
}

function findInteractionForEdge(graph: ExplorationGraph, edgeId: string): InteractionRecord | undefined {
  return Object.values(graph.interactions).find((interaction) => interaction.edgeId === edgeId);
}

function findInteractionForAttempt(graph: ExplorationGraph, attemptId: string): InteractionRecord | undefined {
  const edge = graph.edges[graph.attempts[attemptId]?.edgeId ?? ""];
  return edge ? findInteractionForEdge(graph, edge.id) : undefined;
}

function getReplayPath(graph: ExplorationGraph, stateId: string): string[] {
  const state = graph.states[stateId];
  if (!state) throw new Error(`Unknown graph state: ${stateId}`);
  const path: string[] = [];
  let current: string | undefined = state.id;
  while (current) {
    path.push(current);
    current = graph.states[current]?.predecessorStateId;
  }
  return path.reverse();
}
