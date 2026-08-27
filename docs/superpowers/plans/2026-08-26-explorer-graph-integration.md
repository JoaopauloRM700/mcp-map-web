# Cross-Mode Exploration Memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate one JSON-serializable exploration memory for every internal mapping path: active Playwright, manual Playwright watch, Chromium CDP, and the browser extension observer.

**Architecture:** Keep state canonicalization and graph invariants in `src/core/exploration-graph.ts`, and add a small session recorder that all engines use to register observations consistently. Active Playwright actions remain real executed actions; watch, CDP, and extension events are recorded with explicit manual or observational provenance. The graph will also aggregate a cross-state element memory and retain interaction records without claiming causality that the observer cannot know.

**Tech Stack:** TypeScript, Vitest, Playwright, Chromium CDP, browser extension collector, existing `PageState`, `StateChange`, and `MapResult` contracts.

**Spec:** `docs/GRAPH_MODEL.md`

## Global Constraints

- Support only internal project paths; do not implement a client adapter for the official `@playwright/mcp` server.
- Every internal `MapResult` with an initial state must expose `explorationGraph`.
- Keep active Playwright action records distinct from manual and passive observations.
- Do not infer that a DOM change was caused by a specific user action when the source did not provide that causal link.
- Preserve the existing safety filters and active explorer behavior.
- Keep the graph JSON-serializable and session-scoped.
- Preserve the CDP path's independence from Playwright imports and APIs.
- Use TDD for every production behavior change.
- Do not implement LLM policy selection, frontier search, or backtracking in this increment.

---

### Task 1: Generalize graph memory and add the shared session recorder

**Files:**
- Modify: `src/core/exploration-graph.ts`
- Create: `src/core/graph-session.ts`
- Modify: `src/core/types.ts`
- Test: `tests/exploration-graph.test.ts`
- Create: `tests/graph-session.test.ts`

**Interfaces:**
- Consumes: `PageState`, `CanonicalState`, `ExplorationAction`.
- Produces: `ExplorationGraph.elements`, `ExplorationGraph.interactions`, `createGraphSession()`, and explicit observation actions for non-automated sources.

- [x] **Step 1: Write failing graph-memory tests**

Add tests that assert a graph aggregates canonical elements across the root and a later state, and that a session records an observation transition without pretending it was a click:

```typescript
const session = createGraphSession("session-1", state());
session.observe(state({ url: "https://example.com/modal" }), {
  trigger: "event:click",
  origin: "manual",
  eventType: "click"
});

expect(Object.keys(session.graph.elements)).toHaveLength(2);
expect(Object.keys(session.graph.interactions)).toHaveLength(1);
expect(Object.values(session.graph.edges)[0].action.actionType).toBe("observation");
expect(Object.values(session.graph.edges)[0].action.origin).toBe("manual");
```

- [x] **Step 2: Run the focused tests and verify RED**

Run:

```bash
npx vitest run tests/graph-session.test.ts tests/exploration-graph.test.ts
```

Expected: the new test fails because the shared recorder and aggregated memory fields do not exist.

- [x] **Step 3: Implement the graph memory additions**

Extend the graph with serializable records:

```typescript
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
  kind: "action" | "observation";
  fromStateId: string;
  toStateId?: string;
  edgeId?: string;
  action: ExplorationAction;
  status: "blocked" | "executed" | "failed" | "observed";
  eventType?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}
```

Add `elements` and `interactions` collections to `ExplorationGraph`. Update `createExplorationGraph()` and `recordTransition()` to index canonical elements. Add `recordObservedInteraction()` for manual/passive events and preserve `edges` for transitions.

The new `src/core/graph-session.ts` should expose:

```typescript
export interface GraphSession {
  graph: ExplorationGraph;
  currentStateId: string;
  transition(afterState: PageState, action: ExplorationAction): RecordedTransition;
  observe(afterState: PageState, input: ObservationInput): RecordedTransition;
  recordAttempt(input: RecordActionAttemptInput): ActionAttempt;
  recordEvent(input: RecordObservedInteractionInput): InteractionRecord;
}
```

`observe()` must create an `actionType: "observation"` action with `origin` and `policy` metadata, and `recordEvent()` must preserve an event even when no state transition follows.

- [x] **Step 4: Run the focused tests and verify GREEN**

Run:

```bash
npx vitest run tests/graph-session.test.ts tests/exploration-graph.test.ts
```

Expected: all focused graph tests pass, including the pre-existing state, cycle, and failed-attempt tests.

### Task 2: Integrate the shared memory with active and manual Playwright

**Files:**
- Modify: `src/core/explorer.ts`
- Modify: `src/core/mapper.ts`
- Modify: `src/core/types.ts`
- Modify: `tests/explorer-graph-integration.test.ts`
- Modify: `tests/mapper.integration.test.ts`

**Interfaces:**
- Consumes: `GraphSession`, runtime mutations, and Playwright page events.
- Produces: graph memory in both `mapWebPage()` and `watchWebPage()` results, with manual event provenance in watch mode.

- [x] **Step 1: Write failing watch-memory tests**

Extend the browser fixture so a manual-style click event causes a DOM change, and assert that `watchWebPage()` returns a graph with a state transition and an observation action rather than an automated click attempt:

```typescript
expect(result.explorationGraph).toBeDefined();
expect(Object.keys(result.explorationGraph?.states ?? {})).toHaveLength(2);
expect(Object.values(result.explorationGraph?.edges ?? {})[0].action.actionType).toBe("observation");
expect(Object.values(result.explorationGraph?.edges ?? {})[0].action.origin).toBe("manual");
```

Add a unit-level assertion that an event without a state change remains in `graph.interactions`.

- [x] **Step 2: Run the focused browser tests and verify RED**

Run:

```bash
RUN_BROWSER_TESTS=1 npx vitest run tests/mapper.integration.test.ts -t "watches a page"
```

Expected: failure because watch results currently do not contain graph memory.

- [x] **Step 3: Implement the Playwright integration**

Create a graph session after the watch initial capture. Replace direct result construction with the session graph, and call `session.observe()` for each relevant watch state change. Add a lightweight page event observer for `click`, `focusin`, `input`, `change`, and `submit`; drain those events each polling cycle and call `session.recordEvent()` with target metadata. Keep external navigation as an observation transition only when a state is captured; ignored external pages must not become graph states.

Keep `explorePage()` on the same recorder so active actions still use `actionType: "click"`, `origin: "automated"`, and `safe-sequential-v0`.

- [x] **Step 4: Run the focused tests and verify GREEN**

Run:

```bash
RUN_BROWSER_TESTS=1 npx vitest run tests/explorer-graph-integration.test.ts tests/mapper.integration.test.ts
```

Expected: active mapping and watch mapping both expose graph states, edges, attempts, interactions, and element memory.

### Task 3: Integrate graph memory with the Chromium CDP observer

**Files:**
- Modify: `src/observer/cdp-watcher.ts`
- Create: `tests/cdp-watcher.test.ts`

**Interfaces:**
- Consumes: CDP snapshots and mutation-derived triggers.
- Produces: `source: "chromium-cdp"` results with observation edges, event records, and aggregated element memory.

- [x] **Step 1: Write failing CDP graph tests**

Add a focused test around an exported CDP graph-building helper that asserts two snapshots produce two graph states, one observation edge, and an element memory entry:

```typescript
const result = buildCdpGraphResult(initialState, nextState);
expect(result.explorationGraph).toBeDefined();
expect(Object.keys(result.explorationGraph!.states)).toHaveLength(2);
expect(Object.values(result.explorationGraph!.edges)[0].action.origin).toBe("passive");
expect(Object.values(result.explorationGraph!.edges)[0].action.actionType).toBe("observation");
```

- [x] **Step 2: Run the focused test and verify RED**

Run:

```bash
npx vitest run tests/cdp-watcher.test.ts
```

Expected: failure because CDP results currently omit `explorationGraph`.

- [x] **Step 3: Implement CDP recording**

Create a graph session from the initial CDP state. For every relevant snapshot, call `session.observe()` with trigger `cdp_poll`, origin `passive`, and mutation summary metadata. Record route mutation events as interaction records when available, without importing Playwright or executing browser actions.

- [x] **Step 4: Run the focused test and verify GREEN**

Run:

```bash
npx vitest run tests/cdp-watcher.test.ts
```

Expected: CDP graph tests pass and existing CDP behavior remains unchanged.

### Task 4: Integrate graph memory with the browser extension collector

**Files:**
- Modify: `src/observer/collector.ts`
- Modify: `src/extension/content-script.ts`
- Modify: `tests/observer-collector.test.ts`

**Interfaces:**
- Consumes: extension snapshots and interaction event payloads.
- Produces: `source: "browser-extension-observer"` results with graph state transitions, event memory, and element memory.

- [x] **Step 1: Write failing extension graph tests**

After posting the initial and changed snapshots, assert that the persisted JSON contains graph states, an observation edge, and the event record after posting a click event:

```typescript
expect(persisted.explorationGraph).toBeDefined();
expect(Object.keys(persisted.explorationGraph.states)).toHaveLength(2);
expect(Object.values(persisted.explorationGraph.edges)[0].action.origin).toBe("manual");
expect(Object.values(persisted.explorationGraph.interactions).some((item) => item.eventType === "click")).toBe(true);
```

- [x] **Step 2: Run the focused test and verify RED**

Run:

```bash
npx vitest run tests/observer-collector.test.ts
```

Expected: failure because the collector currently stores only state changes and logs.

- [x] **Step 3: Implement extension recording**

Create the graph session on the first snapshot. Use `session.observe()` for changed snapshots, using the payload trigger and origin `manual`. In `ingestEvent()`, call `session.recordEvent()` with the event type, target, URL, and details. Ensure the collector remains tolerant of an event arriving before the first snapshot by retaining it in a pending event list and flushing it after graph initialization.

Update the extension payload types only as needed to preserve existing privacy behavior; do not add raw input values to graph metadata.

- [x] **Step 4: Run the focused test and verify GREEN**

Run:

```bash
npx vitest run tests/observer-collector.test.ts
```

Expected: extension output contains the same graph contract as the other internal paths.

### Task 5: Update documentation and perform full verification

**Files:**
- Modify: `docs/GRAPH_MODEL.md`
- Modify: `docs/ARCHITECTURE.md`
- Modify: `docs/OUTPUT_SCHEMA.md`
- Modify: `docs/EXTENSION_OBSERVER.md`

**Interfaces:**
- Consumes: the shared graph and memory contract implemented in Tasks 1-4.
- Produces: academically traceable documentation for all internal observation paths.

- [x] **Step 1: Document the common graph contract**

Document that all internal sources emit `explorationGraph`, define `elements` and `interactions`, and distinguish `automated`, `manual`, and `passive` provenance. Clarify that passive observations record evidence of temporal state change but do not prove the action that caused it.

- [x] **Step 2: Document privacy and causality constraints**

State that extension and CDP paths do not execute actions, sensitive input values remain excluded, and event records preserve metadata without raw secrets.

- [x] **Step 3: Run typecheck, tests, and formatting checks**

Run:

```bash
npm run typecheck
npm test
RUN_BROWSER_TESTS=1 npx vitest run tests/mapper.integration.test.ts
git diff --check
```

Expected: typecheck exits 0, the non-browser suite passes with only its existing skips, browser integration tests pass, and `git diff --check` reports no whitespace errors.
