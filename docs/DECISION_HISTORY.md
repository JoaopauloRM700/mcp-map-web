# Decision history and exploration coverage

_Academic design note for the exploratory web-testing agent - version 0.2, 2026-08-26._

## 1. Scope

This document separates five related but different artifacts:

1. the observed interface-state graph;
2. the temporal history of observations and actions;
3. the tree of decisions made during one exploration run;
4. coverage projections computed from the previous artifacts;
5. page-scoped functionality memory and its verification history.

They must not be collapsed into a single tree. A tree is useful for representing one run and its branches, while the state graph is the reusable memory that merges equivalent states reached through different paths.

## 2. Diagnosis of the DemoQA run

The analyzed artifact is `artifacts/demoqa-cdp-map.json`, produced by the Chromium CDP observer for `https://demoqa.com/`.

| Measure | Observed value | Interpretation |
| --- | ---: | --- |
| Abstract states | 21 | Canonical observations retained as nodes |
| Transition edges | 21 | State changes detected by the polling observer |
| Action attempts | 21 | One observation attempt per recorded change |
| Canonical elements | 130 | Aggregated element signatures across states |
| Interactions | 21 | Observation records linked to polling transitions |
| Routes | 8 | Root, Elements, Text Box, Check Box, Radio Button, Web Tables, Buttons, and Links |
| Detected cycles | 1 | `state_018 -> state_019 -> state_018` |
| Explicit human decisions | 0 | The artifact predates direct CDP event capture |

The important result is not that the run is wrong. It successfully demonstrates passive perception, route discovery, DOM change detection, element memory, state deduplication, and cycle detection. However, it does not yet prove which human action caused each transition.

Every recorded edge in this artifact has `action.label = "cdp_poll"`, `action.origin = "passive"`, and `action.actionType = "observation"`. Therefore, the 21 edges are an **observation graph**, not a decision trace. The visual linearity is explained by the viewer layout placing observations in depth order. The graph should not be interpreted as a 21-step decision tree.

The old artifact also marks all 21 states as frontier states. That is an implementation limitation of the previous CDP projection: a passive observer does not know which candidate actions an agent has selected or exhausted. New observation-only graphs use `frontierMode = "observation"` and do not claim an action frontier.

## 3. Recommended graph taxonomy

### 3.1 Primary model: labeled transition system

The research object is an **observation-induced labeled transition system**:

\[
G_k = (S_k, A_k, E_k, s_0, \lambda)
\]

where:

- `S_k` is the set of abstract interface states observed in session `k`;
- `A_k` is the set of action or observation labels;
- `E_k` is the set of directed state transitions;
- `s_0` is the initial state;
- `lambda` contains labels and evidence such as actor, policy, risk, selectors, timing, mutations, and oracle results.

In the implementation this is a **rooted, attributed, labeled directed multigraph**. It is a multigraph because two distinct controls can connect the same state pair. It is directed because an action and its inverse are not necessarily equivalent. It permits self-loops, cycles, repeated visits, and multiple paths to one canonical state.

It is not primarily:

- a URL graph, because modals, menus, validation, tabs, and asynchronous updates can change state without changing the route;
- a tree, because the same state can be reached by several paths and cycles are natural;
- a DAG, because back navigation and repeated controls create cycles;
- a Markov chain, unless transition probabilities are later estimated from repeated runs;
- a generic knowledge graph, although the JSON can be represented as a property graph for storage or querying.

### 3.2 Temporal history

The complete run is an append-only event sequence:

\[
H_k = \langle h_1, h_2, \ldots, h_n \rangle
\]

Each entry references a decision, observation, or backtrack record. The history is evidence and must not be rewritten when the agent returns to an earlier state. This is an event-sourcing rule: correction changes the exploration cursor, not the experimental record.

### 3.3 Decision tree

For one run, the decision representation is a **rooted ordered history tree**, also called a trajectory tree or an unfolding tree. A tree node records the context in which an alternative was selected and points to the resulting state. The same graph state may occur in multiple tree nodes because it may be reached through different histories.

This tree answers questions such as:

- Which action was selected at this point?
- Which alternatives were considered but not selected?
- Which policy, score, risk rule, or rationale led to the choice?
- What state or outcome followed the choice?
- At which point did the exploration backtrack?

The tree is therefore a **history projection of the graph**, not the application model itself.

If a future policy must represent all possible environment outcomes, the search structure can be extended to an **AND-OR tree**:

- OR nodes represent an agent choice among actions;
- AND nodes represent the set of relevant outcomes that must be considered under nondeterminism.

The current manual/CDP run does not justify an AND-OR interpretation because it records one observed outcome at a time. A future MCTS policy would operate over a search tree of histories, using the state graph as a transposition table to merge equivalent states.

## 4. Decision record

Every action selection should produce a decision record, even when the action is blocked or produces no state change. A decision contains:

- decision point state;
- actor: `human`, `policy`, or `system`;
- policy name and version;
- selected action and target element;
- alternatives, rank, and score when available;
- rationale and safety result;
- resulting state, edge, attempt, and interaction references;
- timestamp and sequence number.

The current implementation persists these records under `explorationGraph.decisions`. Human `click`, `input`, `change`, `submit`, and `keydown` events captured by CDP are represented as observed human decisions. The record explicitly says that no automated browser action was executed.

## 5. Page functionality memory

An element map is a perception artifact. A functionality record is a derived, page-scoped hypothesis that an element exposes a capability such as navigation, button action, form input, toggle, disclosure, tab, or another interaction. The distinction is important: seeing a button establishes availability, not correctness.

Each discovered functionality starts with `verificationStatus = unverified`. An observed human interaction or an executed authorized action creates a `functionalityChecks` entry. The current status becomes `verified` when the interaction was exercised and recorded; this is behavioral exercise coverage, not an oracle-backed claim that the implementation is defect-free.

Each normalized route has a `pageExplorations` record. The active page is `in_progress`; when a route change occurs, the previous page receives a persisted lifecycle event and becomes `explored` only when all its discovered functionalities were verified, otherwise `partially_explored`. The next route starts a separate `in_progress` record, while functionality memory from the previous page remains available for analysis and replay.

The status `verified` means that the functionality was exercised or an authorized action was observed. It does not mean that an oracle proved the expected result. Until oracle support is implemented, the experiment should report this as interaction coverage, separately from defect-free functional coverage.

## 6. Backtracking semantics

Backtracking must never mean deleting a branch. It has three parts:

1. `fromStateId`: the current graph state;
2. `toStateId`: the known state selected as the recovery point;
3. `replayPathStateIds` and `replayEdgeIds`: the path a future controller can replay to recover the state.

`GraphSession.backtrackTo()` currently performs a logical cursor move and stores a `BacktrackRecord` with `mode = "logical"`. A browser adapter can later execute the corresponding Playwright or CDP navigation and then confirm the resulting observation. That adapter should use `mode = "browser"` only after the browser confirms the return.

The graph remains append-only:

```text
state A --action 1--> state B --action 2--> state C
                          |
                          +--backtrack--> state B
                                         +--action 3--> state D
```

The new branch is represented in the decision tree and history, while `action 1` and `action 2` remain available for coverage and replay analysis.

## 7. Coverage model

Coverage is a projection, not a property of state identity. The implementation currently persists identifiers and counts under `explorationGraph.coverage`.

The following projections are defensible for black-box exploration:

| Projection | Numerator | Use |
| --- | --- | --- |
| State discovery | Unique canonical state IDs | Reachability and novelty |
| Observed state | States reached by passive/manual observation | Perception coverage |
| Executed state | States reached after an automated action | Active exploration coverage |
| Transition | Unique edge IDs or action-result signatures | Behavioral relation discovery |
| Element | Canonical element IDs | Structural UI coverage |
| Route | Unique normalized routes | Navigation breadth |
| Decision | Decision records | Policy activity and human traceability |
| Branch | Selected versus not-selected alternatives | Decision-space coverage |
| Recovery | Backtrack records that reach the target state | Recovery capability |
| Repetition | Repeated visits, no-change edges, and repeated actions | Exploration efficiency |

For an open-ended public site, a percentage such as `21/100` is not scientifically meaningful unless the denominator is defined. The project should report discovery counts and rates for DemoQA, and use a controlled application with a known feature inventory `F*` for relative functional coverage.

For the controlled benchmark, define:

\[
coverage_{tested} = \frac{|F_{tested} \cap F^*|}{|F^*|}
\]

where a feature is counted as tested only when an authorized action exercises it and an oracle evaluates the outcome. Merely seeing a link or a button belongs to observed coverage, not tested functional coverage.

## 8. Relation to the research proposal

The attached paper describes a preliminary architecture combining structural perception, state representation, graph memory, adaptive decision, risk control, oracles, and reproducible evidence. It motivates the separation used here, but it does not prescribe a single graph or tree type. The taxonomy above is a design decision for this implementation and must remain open to revision after the complete literature review.

The proposed policy treatments map naturally to the new records:

- `B0`: safe random baseline, recorded as policy decisions with random selection metadata;
- `B1`: graph heuristic, with novelty, frontier, repetition, and risk scores;
- `B2`: limited-context LLM, with prompt/context hash and selected alternative;
- `P1`: hybrid policy, combining graph, novelty, heuristics, optional LLM, oracles, and risk control.

For reproducibility, each experiment should persist the policy identifier, policy version, model identifier when applicable, action budget, time budget, browser version, viewport, application version, seed, and canonicalization version.

## 9. Next implementation increments

1. Record candidate alternatives and scores at every policy decision.
2. Add a controlled feature taxonomy so functional coverage has a denominator.
3. Add oracle results and evidence references to transitions and decisions.
4. Implement a browser adapter for replay and confirmed backtracking.
5. Implemented: add a decision-tree view to the visualizer alongside the state-graph view.
6. Export a normalized event log for statistical analysis across repeated runs.

The current schema already reserves `evidence` and `anomalies`. They remain empty until a future detector/oracle creates a finding, links screenshots or console/network/trace artifacts, and stores reproducible replay steps.

## 10. Current implementation traceability

| Concept | JSON location | Implementation |
| --- | --- | --- |
| State graph | `explorationGraph.states`, `edges` | `src/core/exploration-graph.ts` |
| Attempts | `explorationGraph.attempts` | `recordActionAttempt()` |
| Element memory | `explorationGraph.elements` | `indexStateElements()` |
| Interaction memory | `explorationGraph.interactions` | `recordObservedInteraction()` and session adapters |
| Decision records | `explorationGraph.decisions` | `recordDecision()` and `GraphSession` |
| Decision history tree | `explorationGraph.decisionTree` | `GraphSession` tree projection |
| Append-only history | `explorationGraph.history` | decision, observation, and backtrack entries |
| Backtracking | `explorationGraph.backtracks` | `GraphSession.backtrackTo()` |
| Coverage | `explorationGraph.coverage` | `refreshCoverage()` |
| Page memory | `explorationGraph.pageExplorations`, `pageHistory` | `recordPageObservation()` and `recordPageCursorMove()` |
| Functionality memory | `explorationGraph.functionalities` | `deriveFunctionalities()` and `recordPageObservation()` |
| Functionality verification | `explorationGraph.functionalityChecks` | `recordFunctionalityCheck()` and `GraphSession` |
| Future evidence | `explorationGraph.evidence` | Reserved for oracle/detector integration |
| Future anomalies | `explorationGraph.anomalies` | Reserved; no automatic defect detection in v1 |
