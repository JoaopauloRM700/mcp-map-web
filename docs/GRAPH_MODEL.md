# Formal graph model and state equivalence

_Provisional research specification for the exploratory web-testing agent — version 0.1, 2026-08-17._

---

## 📋 Purpose and status

This document defines the current formal model for representing exploratory sessions as a graph and for deciding when two observations of a web interface represent the same abstract state.

The specification is intentionally provisional. It records the reasoning available at the current stage of the research so that later literature findings, advisor feedback, implementation results, and experimental evidence can revise it explicitly rather than silently changing the method.

The document separates three levels that should not be conflated:

1. **Research model:** an observation-induced labeled transition system for black-box exploration
2. **Implementation structure:** an attributed directed multigraph stored for a session
3. **Evaluation view:** projections of the graph used to measure state, transition, and functional coverage

The current repository already provides part of the perception layer through `PageState`, extracted elements, accessibility snapshots, state-change records, Playwright, and the passive CDP observer. The graph specified here is the next layer; it is not yet an implementation contract.

The main project documents are [the architecture description](./ARCHITECTURE.md), [the output schema](./OUTPUT_SCHEMA.md), [the exploration policy](./EXPLORATION_POLICY.md), and [the master’s design document](./SDD_MESTRADO.md).

## 🎯 Research role of the graph

The graph is not intended to be a generic knowledge graph or a log database. Its scientific purpose is to make exploratory behavior measurable and reproducible.

The graph must support:

- detecting cycles and repeated exploration;
- identifying safe frontiers that have not yet been exercised;
- comparing exploration policies under the same action and time budgets;
- reconstructing the path that led to a state or finding;
- separating observed functionality from functionality actually tested;
- applying backtracking when a path reaches a dead end;
- associating anomalies with the transition and evidence that produced them.

This choice follows the direction already identified in the project synthesis: web exploration should be represented through states, actions, and transitions, while task completion, functionality discovery, anomaly detection, and reproducibility should be measured separately. The synthesis remains a provisional research source because its evidence was extracted from selected excerpts and still requires confirmation against the complete publications.

## 🧭 Conceptual distinction between hidden state and observation

A browser agent does not directly observe the complete state of the application. Server-side data, timers, asynchronous processes, hidden components, and business rules may remain unobserved. Therefore, the graph must not claim to represent the application’s true internal state.

Let:

- (z_t in mathcal{Z}) be the latent application state at time (t);
- (o_t in mathcal{O}) be the observation available to the agent;
- (s_t in mathcal{S}) be the abstract interface state used by the graph;
- (alpha_	heta) be the state-abstraction function parameterized by the current canonicalization policy.

The relationship is:

\[
z_t \longrightarrow o_t \xrightarrow{\alpha_\theta} s_t
\]

The graph stores (s_t), not (z_t). The term **state** in this document therefore means **abstract observed interface state**. This wording will be used in the article to avoid overstating what black-box perception can establish.

The observation may contain:

\[
o_t = \langle u_t, \tau_t, d_t, x_t, q_t, n_t, v_t, m_t \rangle
\]

where:

- (u_t): normalized URL and route information;
- (	au_t): page title or equivalent document context;
- (d_t): normalized relevant DOM representation;
- (x_t): accessibility-tree representation;
- (q_t): relevant dynamic component states, such as dialogs, menus, tabs, and form states;
- (n_t): network and console observations associated with the capture window;
- (v_t): optional visual representation or fingerprint;
- (m_t): mutation and stabilization metadata.

Console and network events are primarily evidence about the observation and its transition. They should not automatically become part of state identity, because the same interface state may be reached with different diagnostic logs.

## 🧱 Formal graph definition

The exploration graph for session (k) is defined as:

\[
\mathcal{G}_k = \langle V_k, E_k, Q_k, v_0, \lambda_V, \lambda_E, \lambda_Q \rangle
\]

with:

- (V_k): abstract interface-state nodes;
- (E_k): observed transition edges between state nodes;
- (Q_k): action-attempt records, including blocked and failed attempts that do not produce a transition edge;
- (v_0 \in V_k): root state captured at the beginning of the session;
- (lambda_V): node attributes and state evidence;
- (lambda_E): transition attributes, action labels, outcomes, and oracle results;
- (lambda_Q): action-attempt attributes, including safety decisions;
- (k): session scope and experimental context.

The graph is a **rooted, labeled, attributed directed multigraph**. It is a multigraph because distinct actions may connect the same pair of abstract states. It is directed because the reverse action is not necessarily available or equivalent. It is attributed because risk, policy, evidence, timing, and oracle results are part of the experimental record.

The research interpretation is an **observation-induced labeled transition system**. The implementation may use JSON adjacency lists, an in-memory graph, or another storage mechanism without changing this interpretation.

### State nodes

Each state node (v_i \in V_k) has the abstract form:

\[
v_i = \langle id_i, key_i, \sigma_i, c_i, p_i, \epsilon_i, \phi_i \rangle
\]

where:

- (id_i): graph-local identifier;
- (key_i): canonical state key;
- (sigma_i): canonical state summary;
- (c_i): visit and discovery counters;
- (p_i): minimum observed depth and predecessor references;
- (epsilon_i): evidence references, such as screenshots and snapshots;
- (phi_i): functionality references observed or tested in this state.

The state key must be deterministic within the same canonicalization version. A cryptographic or non-cryptographic hash may be used as an identifier, but the canonical representation remains the scientific source of identity; a hash alone is not the definition of equivalence.

### Transition edges

Each transition edge (e_j \in E_k) has the form:

\[
e_j = \langle id_j, from_j, to_j, a_j, r_j, \Delta_j, \omega_j, \epsilon_j \rangle
\]

where:

- `from` and `to`: source and destination state identifiers;
- (a_j): executed action descriptor;
- (r_j): risk classification and authorization result;
- (Delta_j): observed differences between the source and destination observations;
- (omega_j): oracle evaluations associated with the transition;
- (epsilon_j): evidence references for replay and analysis.

An executed action that produces no relevant interface change is represented as a self-loop, subject to the stabilization policy. An action that is blocked before execution is not a transition edge; it is recorded in (Q_k). This distinction prevents a safety rejection from being incorrectly interpreted as an application behavior.

### Action-attempt records

The attempt log (Q_k) records proposed, authorized, blocked, failed, and executed actions. Each record should include:

- source state identifier;
- candidate action identifier and target identity;
- proposed policy and decision reason;
- risk classification;
- safety decision;
- execution result, if executed;
- destination state identifier, if a transition was captured;
- timing and error information;
- oracle and evidence references.

This log is necessary for measuring blocked actions, repeated proposals, unsafe-action prevention, and policy cost. It is separate from the transition graph because not every attempted action changes the observed state.

### Graph invariants

The initial implementation should preserve these invariants:

1. Every node belongs to exactly one exploration session.
2. Every transition edge has one source state and one captured destination state.
3. Every transition edge has exactly one executed action record.
4. Every blocked action is represented in the attempt log and does not create a false application transition.
5. Every node and edge is traceable to at least one observation or execution record.
6. State identity is computed with a declared canonicalization version.
7. A graph may contain self-loops, cycles, parallel edges, and multiple paths to the same state.

The following diagram summarizes the intended data flow.

```mermaid
flowchart LR
    accTitle: Graph construction and coverage
    accDescr: Observations are canonicalized into abstract interface states, connected by executed actions, and projected into coverage and replay evidence.

    observe["Capture observation"] --> canonicalize["Canonicalize observation"]
    canonicalize --> state_key["Compute state key"]
    state_key --> state_node["Reuse or create state node"]
    state_node --> candidate["Generate action candidate"]
    candidate --> safety["Apply safety policy"]
    safety -->|blocked| attempt_log["Record action attempt"]
    safety -->|allowed| execute["Execute action"]
    execute --> observe_after["Capture post-action observation"]
    observe_after --> canonicalize_after["Canonicalize post-action observation"]
    canonicalize_after --> transition["Create transition edge"]
    transition --> oracle["Apply oracles"]
    oracle --> evidence["Store evidence and replay path"]
    transition --> coverage["Update coverage projection"]

    classDef observation fill:#dbeafe,stroke:#2563eb,color:#1e3a5f
    classDef decision fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef record fill:#dcfce7,stroke:#16a34a,color:#14532d

    class observe,observe_after,canonicalize,canonicalize_after observation
    class candidate,safety,execute decision
    class state_key,state_node,attempt_log,transition,oracle,evidence,coverage record
```

## 🔑 State abstraction and canonicalization

State equivalence is defined through deterministic canonicalization rather than a raw URL, a raw DOM snapshot, or an unconstrained similarity score.

Let (kappa_\theta : \mathcal{O} \to \mathcal{K}) be the canonicalization function and (H) a digest function. The state key is:

\[
key_\theta(o) = H(\kappa_\theta(o))
\]

The base equivalence relation is:

\[
o_i \equiv_\theta o_j
\iff
\kappa_\theta(o_i) = \kappa_\theta(o_j)
\]

Because the relation is equality over a deterministic canonical representation, it is reflexive, symmetric, and transitive. This property is important for deduplication, graph statistics, and reproducible replay.

### Canonical state components

Version 0.1 proposes the following canonical components:

| Component | Included representation | Treatment of dynamic data |
| --- | --- | --- |
| Origin and route | Scheme, origin, normalized path, meaningful query parameters | Remove tracking parameters; preserve parameters that alter content |
| Visible structure | Relevant visible landmarks and interactive elements | Exclude unstable generated identifiers and timestamps |
| Accessibility | Roles, accessible names, hierarchy, and relevant ARIA states | Preserve semantic state changes such as expanded, selected, checked, and pressed |
| Interaction context | Open dialogs, expanded menus, active tabs, visible validation messages, and loading status | Treat context changes as state-relevant even when the URL is unchanged |
| Form state | Control type and coarse value state | Do not persist raw sensitive values; use categories such as empty, non-empty, selected, or invalid |
| Relevant content | Stable text or content signatures that affect the interface | Normalize whitespace and known volatile tokens; preserve meaningful labels and messages |
| Visual representation | Optional screenshot or visual fingerprint | Excluded from identity by default; retained as evidence or an ablation input |

The canonical representation must be versioned. A change to normalization rules can change the graph, coverage values, and experimental results, so the canonicalization version must be reported with every artifact.

### Stabilization requirement

An observation should be marked as stable only after the configured wait policy indicates that the relevant interface has settled. Unstable observations may be retained as temporal evidence, but they should not silently become canonical state nodes. Otherwise, asynchronous rendering can inflate the number of states without representing distinct testable configurations.

The stabilization policy is an implementation parameter and an experimental factor to be documented. It may use a combination of:

- a bounded wait after navigation or action;
- absence of relevant DOM or accessibility mutations for a window;
- completion or timeout of known loading indicators;
- network-idle or application-specific readiness signals.

No single signal is assumed to prove that the application is globally stable.

### Why raw similarity is not the base equivalence relation

A weighted similarity score is useful for diagnosing near-duplicate observations, but a threshold relation may not be transitive. For example, observation (o_1) may be similar to (o_2), and (o_2) to (o_3), while (o_1) is not similar to (o_3). If such a relation is used directly as equality, graph membership becomes order-dependent.

Therefore, version 0.1 uses exact equality after controlled normalization. Future versions may add approximate matching as a separate **state-reconciliation** mechanism, provided that the clustering algorithm, threshold, tie-breaking, and uncertainty are specified and evaluated independently.

## 🧩 Functional coverage as a graph projection

State coverage and functional coverage are related but different.

Let (F) be the set of functional units inferred from the interface. A functional unit is an observable, interaction-oriented feature such as:

- opening a menu;
- changing a tab;
- applying a filter;
- opening and closing a dialog;
- triggering client-side validation;
- navigating through an internal link;
- interacting with a table, list, or pagination control.

The initial system does not claim that these units are complete business functionalities. They are **observable functional interaction units** derived from black-box evidence.

Define two graph projections:

\[
F_{obs}(k) = \{f \in F : f \text{ is revealed in an observation during session } k\}
\]

\[
F_{test}(k) = \{f \in F : f \text{ is exercised by an authorized action and evaluated by an oracle}\}
\]

The distinction supports the following measures:

\[
coverage_{observed} = |F_{obs}(k)|
\]

\[
coverage_{tested} = |F_{test}(k)|
\]

When a controlled application provides a known feature universe (F^\ast), relative coverage may be reported:

\[
relativeCoverage_{tested} = \frac{|F_{test}(k) \cap F^\ast|}{|F^\ast|}
\]

For open-ended public applications, absolute coverage is not identifiable without a trusted universe. In that case, the report must use discovery counts, rates, and comparative coverage under equal budgets rather than claiming complete coverage.

The implementation may represent this projection through feature references on nodes and edges. It should not force every feature to become a state node, because a feature can be visible in several states and can require several transitions to test.

## 📏 Coverage and exploration metrics

Version 0.1 defines the following measures as candidates for the controlled evaluation. Their final inclusion depends on the benchmark and the availability of a ground truth.

| Dimension | Measure | Interpretation |
| --- | --- | --- |
| State discovery | Unique canonical states | Number of abstract states reached |
| Transition discovery | Unique transition signatures | Number of distinct executed action-result relations |
| Functional observation | (|F_{obs}|) | Features revealed by perception |
| Functional testing | (|F_{test}|) | Features exercised and evaluated |
| Exploration efficiency | New states per action | Discovery yield under an action budget |
| Repetition | Repeated-action and repeated-state rates | Cost of redundant exploration |
| Navigation depth | Maximum and mean shortest depth | Breadth and depth of exploration |
| Backtracking | Successful recovery to a frontier | Ability to leave dead ends and continue exploration |
| Reproducibility | Replay success rate | Whether findings can be re-executed |
| Safety | Proposed, blocked, and executed risky actions | Effectiveness and cost of risk control |

State and transition counts are not equivalent to bug coverage. An agent may discover many states without finding a defect, or find a defect in a state already known. Bug detection must therefore be reported as a separate oracle outcome.

## 🔁 Replay and path semantics

For every state (v_i), the graph should retain at least one path from (v_0) to (v_i). The preferred path for replay is the shortest successful path according to a declared cost function, for example:

\[
cost(path) = \sum_{e \in path} \left(1 + \lambda_r risk(e) + \lambda_w wait(e)\right)
\]

The first version should preserve the original trajectory as well as a minimized candidate path. These are not interchangeable:

- the **original trajectory** is the complete experimental record;
- the **minimal replay path** is an artifact generated for reproduction and regression testing.

Replay success should be defined operationally, such as reaching the same canonical state or reproducing the same oracle finding within a declared tolerance. Exact pixel equality is not required by this specification.

## 🧪 Decision records for version 0.1

The decisions below are provisional and should be revisited when new literature or experimental evidence changes the trade-offs.

### D-001 — Use a labeled transition system implemented as a directed multigraph

| Item | Record |
| --- | --- |
| Question | What graph type should represent exploratory behavior? |
| Decision | Use an observation-induced labeled transition system, implemented as a rooted attributed directed multigraph |
| Alternatives | URL graph, simple tree, linear event log, raw property graph without transition semantics |
| Rationale | Supports cycles, parallel actions, backtracking, path replay, policy comparison, and transition-based coverage |
| Status | Implemented provisionally |
| Evidence | Project synthesis sections on graph memory, state/action modeling, and coverage; `docs/SDD_MESTRADO.md` sections 9–13 |
| Validation | Implement graph invariants and compare coverage/repetition metrics across baselines |

The URL-only graph was rejected because route identity does not represent modal, menu, tab, validation, or asynchronous changes that occur without navigation. A tree was rejected as the primary model because it duplicates states reached by multiple paths and does not represent cycles naturally. A linear event log remains necessary, but it is evidence rather than the memory model.

### D-002 — Treat parallel actions and self-loops as valid graph behavior

| Item | Record |
| --- | --- |
| Question | Can different actions lead to the same state, or produce no relevant change? |
| Decision | Yes. Preserve parallel edges and explicit self-loops when an executed action is observed and stabilized |
| Rationale | Different controls may produce equivalent states; no-change actions are relevant to repetition, oracle, and policy analysis |
| Risk | The graph may grow with semantically redundant edges |
| Mitigation | Keep edge signatures, repetition metrics, and action-attempt records separate from state-node identity |
| Status | Implemented provisionally |

### D-003 — Use deterministic canonical equality before approximate matching

| Item | Record |
| --- | --- |
| Question | How should equivalent states be deduplicated? |
| Decision | Normalize observations deterministically and compare canonical representations for version 0.1 |
| Rationale | Equality is reproducible and transitive; a raw similarity threshold is order-dependent unless a clustering method is specified |
| Risk | Exact normalization may split near-equivalent states or merge meaningful changes if rules are too aggressive |
| Mitigation | Version canonicalization rules, retain raw evidence, report near-duplicate diagnostics, and evaluate ablations |
| Status | Implemented provisionally |

### D-004 — Keep session graph memory separate from persistent domain memory

| Item | Record |
| --- | --- |
| Question | Should graphs from different runs be merged immediately? |
| Decision | Build and evaluate a graph per controlled session first; postpone cross-session domain memory |
| Rationale | Application versions, data, viewport, browser state, and permissions can change the meaning of a state; session scope improves reproducibility |
| Risk | Repeated sessions cannot directly benefit from prior exploration in the first version |
| Mitigation | Persist the graph and define a later merge study as a separate experiment |
| Status | Proposed |

### D-005 — Treat functional coverage as a projection, not as state identity

| Item | Record |
| --- | --- |
| Question | Should each functionality become a graph node? |
| Decision | Keep state-transition nodes as the core graph and associate observable functional units with nodes and edges |
| Rationale | A functionality can be visible in multiple states and can require multiple interactions; separating the projections avoids conflating interface configuration and feature coverage |
| Risk | Feature extraction may be incomplete or subjective in black-box applications |
| Mitigation | Define feature schemas, use controlled applications with known feature inventories, and distinguish observed from tested features |
| Status | Proposed |

### D-006 — Keep perception, graph memory, and policy independent

| Item | Record |
| --- | --- |
| Question | Should the graph depend on Playwright or an LLM? |
| Decision | Define the graph over neutral observations and actions; adapt Playwright, CDP, heuristics, and future LLM policies at the boundaries |
| Rationale | The scientific comparison concerns perception, memory, and decision policies, not a single vendor or driver; the repository also requires the CDP observer to remain independent from Playwright |
| Risk | The abstraction layer may initially require adapters and additional metadata |
| Mitigation | Reuse the existing `PageState` shape as an input adapter and test the graph independently with fixtures |
| Status | Proposed |

## ⚠️ Threats to validity

The following threats must be carried into the article and evaluation protocol:

| Threat | Consequence | Planned control |
| --- | --- | --- |
| State abstraction bias | The graph may over-merge or over-split interface states | Version rules, inspect canonical examples, and run sensitivity analyses |
| Partial observability | The graph may omit hidden server or business states | State claims as observable-interface claims; use controlled applications where ground truth is available |
| Dynamic rendering noise | Loading and timestamps may inflate state counts | Stabilization policy and volatile-value normalization |
| Feature-label subjectivity | Functional coverage may depend on manual or heuristic tags | Define a feature taxonomy and report annotator/protocol details |
| Browser and viewport effects | Different rendering conditions may produce different graphs | Fix browser, viewport, version, data, and seed within each comparison |
| Safety filtering bias | Blocking risky actions may reduce apparent coverage | Report blocked actions and evaluate safety as a separate outcome |
| Replay instability | External services and time-dependent data may prevent reproduction | Prefer controlled applications and record environment metadata |
| Hash collisions | Different canonical states could share a digest | Retain canonical signatures or collision checks in research artifacts |

## 📌 Open questions for later revisions

These questions are intentionally left open while the literature review continues:

- Should approximate state matching be added after a controlled clustering study?
- Which DOM and accessibility features best predict functional equivalence?
- Should a belief-state representation be introduced for partially observable workflows?
- How should backend data changes be represented when the visible interface is unchanged?
- What feature taxonomy provides the best agreement between annotators?
- When should screenshots participate in state identity rather than only in evidence?
- Should graph memory persist across sessions after application-version and data-context matching?
- Which coverage denominator is defensible for open-ended public applications?

## 🗓️ Evolution log

| Date | Version | Change | Reason |
| --- | --- | --- | --- |
| 2026-08-17 | 0.1 | Defined the graph as an observation-induced labeled transition system implemented as a directed attributed multigraph | Establish an academically interpretable model before coding memory |
| 2026-08-17 | 0.1 | Separated state nodes, transition edges, and action-attempt records | Prevent blocked actions and failed executions from being misrepresented as application transitions |
| 2026-08-17 | 0.1 | Adopted deterministic canonical equality as the first equivalence relation | Preserve transitivity and reproducibility before investigating approximate matching |
| 2026-08-17 | 0.1 | Defined functional coverage as a projection over states and edges | Separate observable features from interface-state identity |
| 2026-08-17 | 0.1 | Restricted the first graph to session scope | Control version, data, browser, viewport, and reproducibility confounders |
| 2026-08-17 | 0.1-impl | Implemented deterministic canonicalization in `src/core/state-abstraction.ts` and routed `createStateHash` through it | Make the formal state identity executable before implementing graph memory |
| 2026-08-17 | 0.1-impl | Added focused tests for volatile identifiers, tracking parameters, accessibility references, ordering, meaningful changes, and unstable observations | Provide executable evidence for the equivalence definition |
| 2026-08-17 | 0.2-impl | Implemented session-scoped graph nodes, transition edges, action attempts, frontiers, cycles, and predecessor paths in `src/core/exploration-graph.ts` | Make graph memory executable without coupling it to browser execution or policy selection |
| 2026-08-17 | 0.2-impl | Added six graph tests covering root creation, deduplication, new states, parallel edges, self-loops, blocked attempts, frontier updates, and ancestor-return cycles | Provide executable evidence for the graph invariants |

Future changes should append a row here and update the decision record that motivated the change.

### Implementation traceability

The version 0.1 formal definition is currently mapped to the repository as follows:

| Formal concept | Implementation | Evidence |
| --- | --- | --- |
| Canonical state key | `canonicalizeState()` in `src/core/state-abstraction.ts` | `tests/state-abstraction.test.ts` |
| Deterministic equivalence | `areEquivalentStates()` | Route, modal, ordering, and volatile-data tests |
| Existing state hash integration | `createStateHash()` in `src/core/change-detector.ts` | Semantic hash regression test in `tests/change-detector.test.ts` |
| Stability eligibility | Optional `PageState.stability` field | Unstable-observation test; not yet populated by capture engines |
| State-node memory | `createExplorationGraph()` and `StateNode` | Root-state and deduplication tests in `tests/exploration-graph.test.ts` |
| Transition memory | `recordTransition()` and `TransitionEdge` | New-state, known-state, self-loop, parallel-edge, and cycle tests |
| Attempt memory | `recordActionAttempt()` and `ActionAttempt` | Blocked-action test; blocked attempts create no transition edges |
| Frontier and paths | `frontier`, `markStateExplored()`, and `getStatePath()` | Frontier and path assertions in graph tests |

This implementation creates session-scoped graph memory but does not yet connect it to the automatic explorer, policy selection, browser execution, coverage projections, persistence across sessions, or LLM decision-making.

## 🔗 Provisional research basis

The following sources support the current direction, but their role in the final article must be confirmed against the complete texts and the final literature protocol:

- [Project architecture](./ARCHITECTURE.md) and [master’s design document](./SDD_MESTRADO.md)
- Local working synthesis: `Sintese Analitica Literatura Testes Exploratorios Web.docx`
- [UIExplorer benchmark](https://arxiv.org/abs/2506.17779), for the distinction between UI exploration and task completion
- [AI Agents for Web Testing](https://arxiv.org/abs/2509.05197), for bug-oriented exploration, trajectory evidence, and interaction reliability concerns
- [A Survey on Web Testing](https://arxiv.org/abs/2503.05378), for dynamic web testing, automation approaches, and replication/safety concerns

These links are working references, not a substitute for the bibliography and source-level verification required in the dissertation.

---

_Last updated: 2026-08-17._
