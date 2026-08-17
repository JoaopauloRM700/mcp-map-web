# Exploration graph memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Implement the first session-scoped exploration graph that deduplicates canonical states, records executed transitions and blocked attempts, preserves cycles and parallel edges, and reconstructs paths.

**Architecture:** Add a pure graph module that consumes `PageState` observations and the canonical state identity from `state-abstraction.ts`. The graph stores state nodes, transition edges, and action attempts in JSON-serializable records; it does not execute browser actions or select policies. New nodes are indexed by canonical key, while every executed action receives its own edge.

**Tech Stack:** TypeScript, Vitest, existing `PageState`, `ActionCandidate`, and canonical state abstraction.

## Global Constraints

- Keep the graph scoped to one exploration session.
- Do not add browser execution, LLM calls, policy selection, or persistent cross-session merging.
- Preserve parallel edges and self-loops.
- Keep blocked attempts separate from application transitions.
- Deduplicate states by `canonicalizeState(pageState).key`.
- Keep all graph data JSON-serializable.
- Preserve the CDP observer's independence from Playwright.
- Use TDD and run a focused test after each graph behavior.
- Update `docs/GRAPH_MODEL.md` with implementation traceability and the evolution record.

---

### Task 1: Define graph behavior through failing tests

**Files:**
- Create: `tests/exploration-graph.test.ts`

**Interfaces:**
- Consumes: `PageState` fixtures and the intended graph API.
- Produces: executable requirements for `createExplorationGraph`, `recordTransition`, `recordActionAttempt`, `markStateExplored`, and `getStatePath`.

- [x] **Step 1: Add fixtures and the first failing graph test**

Create a state fixture with stable timestamps and semantic elements. The first test must assert that a graph starts with one root state and one frontier state:

~~~typescript
const graph = createExplorationGraph("session-1", state());

expect(Object.keys(graph.states)).toHaveLength(1);
expect(graph.rootStateId).toBe(Object.keys(graph.states)[0]);
expect(graph.frontier).toEqual([graph.rootStateId]);
~~~

The test should import `createExplorationGraph` from `src/core/exploration-graph.js`, which does not exist yet.

- [x] **Step 2: Run the focused test and verify RED**

Run:

~~~powershell
npm.cmd test -- tests/exploration-graph.test.ts
~~~

Expected: FAIL because `src/core/exploration-graph.ts` does not exist.

- [x] **Step 3: Add tests for deduplication and new-state transitions**

Add tests with these exact behaviors:

~~~typescript
const graph = createExplorationGraph("session-1", state());
const rootStateId = graph.rootStateId;

const result = recordTransition(graph, {
  fromStateId: rootStateId,
  action: action("open-menu"),
  afterState: state({ url: "https://example.com/dashboard?utm_source=run-2" })
});

expect(Object.keys(graph.states)).toHaveLength(1);
expect(result.outcome).toBe("no_change");
expect(result.edge.toStateId).toBe(rootStateId);
~~~

~~~typescript
const graph = createExplorationGraph("session-1", state());
const result = recordTransition(graph, {
  fromStateId: graph.rootStateId,
  action: action("settings"),
  afterState: state({ url: "https://example.com/settings" })
});

expect(Object.keys(graph.states)).toHaveLength(2);
expect(result.outcome).toBe("new_state");
expect(getStatePath(graph, result.edge.toStateId)).toEqual([graph.rootStateId, result.edge.toStateId]);
expect(graph.frontier).toContain(result.edge.toStateId);
~~~

- [x] **Step 4: Add tests for parallel edges and self-loops**

~~~typescript
const graph = createExplorationGraph("session-1", state());
const first = recordTransition(graph, {
  fromStateId: graph.rootStateId,
  action: action("first-control"),
  afterState: state()
});
const second = recordTransition(graph, {
  fromStateId: graph.rootStateId,
  action: action("second-control"),
  afterState: state()
});

expect(first.edge.toStateId).toBe(graph.rootStateId);
expect(second.edge.toStateId).toBe(graph.rootStateId);
expect(Object.keys(graph.edges)).toHaveLength(2);
expect(graph.cycles).toContainEqual([graph.rootStateId, graph.rootStateId]);
~~~

- [x] **Step 5: Add tests for blocked attempts and frontier management**

~~~typescript
const graph = createExplorationGraph("session-1", state());

const attempt = recordActionAttempt(graph, {
  fromStateId: graph.rootStateId,
  action: action("delete"),
  status: "blocked",
  reason: "destructive action"
});

expect(attempt.status).toBe("blocked");
expect(Object.keys(graph.attempts)).toHaveLength(1);
expect(Object.keys(graph.edges)).toHaveLength(0);

markStateExplored(graph, graph.rootStateId);
expect(graph.frontier).toEqual([]);
~~~

- [x] **Step 6: Add a test for a two-node cycle**

~~~typescript
const graph = createExplorationGraph("session-1", state());
const next = recordTransition(graph, {
  fromStateId: graph.rootStateId,
  action: action("settings"),
  afterState: state({ url: "https://example.com/settings" })
});

recordTransition(graph, {
  fromStateId: next.edge.toStateId,
  action: action("back"),
  afterState: state()
});

expect(graph.cycles).toContainEqual([graph.rootStateId, next.edge.toStateId, graph.rootStateId]);
~~~

- [x] **Step 7: Run the full focused test file and confirm RED**

Run:

~~~powershell
npm.cmd test -- tests/exploration-graph.test.ts
~~~

Expected: collection fails because the production graph module is missing.

---

### Task 2: Implement serializable graph types and root-state creation

**Files:**
- Create: `src/core/exploration-graph.ts`
- Test: `tests/exploration-graph.test.ts`

**Interfaces:**
- Consumes: `CanonicalState`, `canonicalizeState`, `PageState`, and the failing tests from Task 1.
- Produces:
  - `ExplorationAction`
  - `StateNode`
  - `TransitionEdge`
  - `ActionAttempt`
  - `ExplorationGraph`
  - `createExplorationGraph(sessionId, initialState)`

Define these interfaces:

~~~typescript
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
~~~

- [x] **Step 1: Add the graph interfaces and deterministic ID helper**

Use IDs `state_001`, `edge_001`, and `attempt_001` based on the current collection length. Keep the graph JSON-serializable; do not use `Map`, `Set`, class instances, or browser objects in public fields.

- [x] **Step 2: Implement root graph creation**

Canonicalize `initialState`, create the root node at depth 0, index its canonical key, and add its ID to `frontier`.

Use `initialState.capturedAt` as the root's `discoveredAt` value so fixture and replay output remain deterministic.

- [x] **Step 3: Run the first focused test**

Run:

~~~powershell
npm.cmd test -- tests/exploration-graph.test.ts -t "starts with"
~~~

Expected: PASS for root creation.

---

### Task 3: Implement transitions, attempts, cycles, and paths

**Files:**
- Modify: `src/core/exploration-graph.ts`
- Test: `tests/exploration-graph.test.ts`

**Interfaces:**
- Consumes: `ExplorationGraph` and `ExplorationAction`.
- Produces:
  - `recordTransition(graph, input)`
  - `recordActionAttempt(graph, input)`
  - `markStateExplored(graph, stateId)`
  - `getStatePath(graph, stateId): string[]`

Use these input contracts:

~~~typescript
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
~~~

- [x] **Step 1: Implement state lookup and validation**

Look up the source node by `fromStateId` and throw an `Error` with the state ID when it does not exist. Look up destination states through `stateIdsByKey`.

- [x] **Step 2: Implement transition deduplication**

For an executed action:

- canonicalize `afterState`;
- reuse the node for an existing canonical key;
- otherwise create a new node with depth `source.depth + 1`;
- classify the outcome as `no_change` when the target is the source, `known_state` when the target exists elsewhere, or `new_state` when the node was created;
- create one new edge for every call, including parallel edges;
- create one executed attempt for every transition;
- increment the target's `visitCount`;
- add new nodes to `frontier`.

- [x] **Step 3: Implement blocked and failed attempts**

Record blocked or failed actions only in `attempts`. Do not create a state or transition edge. Preserve the supplied reason and optional timestamp.

- [x] **Step 4: Implement frontier updates**

Implement `markStateExplored(graph, stateId)` by removing the ID from `frontier` without duplicating or reordering other entries. Throw an `Error` for an unknown state.

- [x] **Step 5: Implement path reconstruction**

Follow `predecessorStateId` from the target to the root and return state IDs in root-to-target order. Return `[rootStateId]` for the root. Guard against malformed predecessor cycles by throwing a descriptive error instead of looping forever.

- [x] **Step 6: Implement cycle recording**

Before adding an edge, calculate the source path with `getStatePath`. If the destination is already on that path, append the path suffix plus the destination to `cycles`. This records self-loops and ancestor-return cycles without claiming that every graph cycle has been exhaustively enumerated.

- [x] **Step 7: Run all graph tests**

Run:

~~~powershell
npm.cmd test -- tests/exploration-graph.test.ts
~~~

Expected: all graph tests pass.

---

### Task 4: Document implementation traceability and verify the repository

**Files:**
- Modify: `docs/GRAPH_MODEL.md`
- Modify: `docs/superpowers/plans/2026-08-17-exploration-graph.md`

**Interfaces:**
- Consumes: passing graph tests and the implemented public interfaces.
- Produces: an auditable link between the formal graph model and source code.

- [x] **Step 1: Add the implementation traceability table**

Document the mapping from formal concepts to `src/core/exploration-graph.ts` types and functions. Explicitly state that this is session-scoped memory and does not yet perform automatic policy selection or persistence across sessions.

- [x] **Step 2: Append the evolution-log entry**

Record the date, version, graph features implemented, tests added, and the fact that graph memory remains independent of browser execution.

- [x] **Step 3: Run typecheck and the complete test suite**

Run:

~~~powershell
npm.cmd run typecheck
npm.cmd test
~~~

Expected: typecheck exits with code 0; all enabled tests pass. Browser/MCP integration tests may remain skipped unless their environment variables are enabled.

- [x] **Step 4: Inspect the final diff**

Run:

~~~powershell
git diff --check
git status --short
git diff --stat
~~~

Confirm that changes are limited to the graph module, graph tests, research documentation, and this plan.
