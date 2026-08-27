# Output Schema

The mapper returns one JSON object designed for an exploratory testing agent.

## Top-Level Fields

- `url`: requested URL.
- `source`: optional mapping source, currently `playwright`, `chromium-cdp`, or the legacy `browser-extension-observer`.
- `sessionId`: session identifier for the internal exploration memory.
- `analyzedAt`: ISO timestamp.
- `initialState`: first mapped state after page load.
- `actionsAvailable`: safe actions found in the current page model.
- `stateChanges`: timeline of relevant changes found during exploration.
- `currentState`: latest mapped state.
- `testCandidates`: ranked elements worth testing.
- `explorationGraph`: session-scoped graph memory produced by every internal mapping path after the initial state is available.
- `artifacts`: generated screenshots or other files.
- `logs`: process logs and recoverable errors.

In watch mode, the CLI also writes a text log beside the main JSON output and a per-URL map index under `pages/index.json`.

In CDP observer mode, the watcher writes the same top-level shape, but `source` is `chromium-cdp` and screenshots are empty.

In browser extension mode, the collector writes the same top-level shape with `source` set to `browser-extension-observer` and screenshots empty. The graph is also persisted in the live output and per-URL maps.

All internal paths emit `explorationGraph` when an initial state exists. Active Playwright actions create automated transitions. Watch, CDP, and extension paths create explicit observation transitions and retain event records; they do not claim that an uncorrelated DOM change was caused by a specific action.

The graph also preserves decision provenance. Human events captured by watch, CDP, or the extension are recorded as observed human decisions when the event type is actionable; passive state changes remain observations. A decision record does not claim automated execution.

## Graph Viewer

The local viewer is a read-only presentation layer over this schema:

```bash
npm run graph:view -- --input artifacts/map.json
```

It accepts either the complete `MapResult` or a direct `ExplorationGraph`. It does not add fields to the mapping output and does not mutate the input. The interface renders `states` and `edges`, and exposes `attempts`, `elements`, `interactions`, `frontier`, and `cycles` through counters and the inspector. Edge colors encode `action.origin`; dashed edges identify `no_change` outcomes and passive observations retain their dashed provenance style.

## Exploration Graph Fields

- `sessionId`: graph-local session identifier.
- `canonicalizationVersion`: state-abstraction version used to compute node identity.
- `frontierMode`: `decision` for an active action frontier or `observation` when the source cannot know which actions an agent has exhausted.
- `rootStateId`: first state captured after navigation.
- `states`: abstract interface states keyed by graph-local state ID.
- `stateIdsByKey`: lookup from canonical state key to graph-local state ID.
- `edges`: executed action transitions between states.
- `attempts`: executed, observed, or failed action attempts; failed attempts do not create edges.
- `elements`: aggregated canonical element memory across observed states, including first/last state and state presence.
- `elementIdsByKey`: lookup from canonical element signature to element-memory ID.
- `interactions`: complete session interaction memory, including transitions and events that produced no state change. Each record has a monotonic `sequence` within the session.
- `decisions`: selected action records with actor, policy, rationale, alternatives, and outcome references.
- `decisionTree`: ordered history tree for the current session; it can repeat a graph state reached through a different path.
- `history`: append-only sequence of decisions, observations, and backtracks.
- `backtracks`: logical or browser-confirmed returns to a known state, including replay paths.
- `coverage`: persisted graph projections for discovered, observed, executed, repeated, and recovered exploration units.
- `functionalities`: page-scoped functionality candidates inferred from actionable or editable mapped elements.
- `pageExplorations`: current and historical status for each normalized page route, including verified and unverified functionality IDs.
- `functionalityChecks`: append-only checks linking a functionality to an observed interaction, executed action, blocked attempt, or failed attempt.
- `pageHistory`: page lifecycle events (`entered`, `updated`, and `left`) with the status snapshot at that point.
- `evidence`: reserved evidence records for screenshots, replay steps, console, network, and trace artifacts.
- `anomalies`: reserved future anomaly records; the current implementation does not detect or classify defects.
- `frontier`: discovered states that remain candidates for future exploration.
- `cycles`: detected self-loops or ancestor-return paths.

The graph represents observed interface states, not hidden application state. `action.origin` distinguishes `automated`, `manual`, and `passive` records. Its first active policy label is `safe-sequential-v0`, meaning the explorer records graph memory while still using the existing safe candidate order.

## Interaction Details

Each `explorationGraph.interactions[id]` can preserve the evidence needed to reconstruct a human or automated interaction:

- `sequence`, `createdAt`, `eventType`, and `target` establish the session order and target identity;
- `tag`, `role`, `id`, `label`, `context`, and `selector` describe the target semantically;
- `coordinates` and `targetArea` preserve where the pointer event occurred and the target rectangle at that time;
- `click` records button (`left`, `middle`, `right`, `back`, or `forward`), click count, modifiers, coordinates, and target area;
- `pointer` records pointer type, button, pressure, pointer id, and modifiers;
- `input` records the input type, field type, value length, checkbox state, selected option, and capture policy;
- `keyboard` records key/code, repetition, and modifiers, with sensitive keys masked;
- `eventTrace` groups the ordered low-level events observed around an action, such as focus, pointer, input, click, and change.

Text capture is enabled by default only for fields that do not match the sensitive-field heuristic. Passwords, tokens, CPF/SSN, cards, CVV/CVC, e-mail, and phone fields still generate `input`/`change` interaction records, marked `valueCapture = "masked"`, but do not persist their value or incremental `data`; their target, event type, sequence, field type, and length remain available for functional coverage. Set `captureInputValues = false` (or use `--capture-input-values false`) to retain lengths and structural input metadata without storing non-sensitive text. This option is available in Playwright, CDP, extension collector, and MCP paths.

## Element Fields

- `elementId`: stable ID inside this mapping run.
- `tag`: HTML tag.
- `text`: visible text, normalized and truncated.
- `role`: explicit or inferred accessibility role.
- `accessibleName`: best-effort accessible name.
- `ariaLabel`: raw `aria-label`.
- `id`: HTML id.
- `className`: raw class string.
- `type`: input/button type when available.
- `suggestedCssSelector`: CSS selector fallback.
- `suggestedPlaywrightSelector`: preferred locator suggestion for generated tests.
- `xpath`: XPath fallback.
- `position`: viewport-relative rectangle.
- `visible`: whether the element is visible.
- `clickable`: whether it appears clickable.
- `editable`: whether it appears user-editable.
- `enabled`: whether it appears enabled.
- `state`: checked, selected, expanded, pressed, current, value length, and related state.
- `context`: semantic area such as header, menu, form, modal, card, table, sidebar, main.

The extension observer can preserve non-sensitive form text when `captureInputValues` is enabled. Sensitive fields never persist raw values; when capture is disabled, non-sensitive inputs retain only structural metadata and length.

## State Change Types

Possible `types` values include:

- `route_changed`
- `title_changed`
- `modal_opened`
- `modal_closed`
- `menu_expanded`
- `menu_collapsed`
- `tab_changed`
- `message_changed`
- `table_or_list_updated`
- `dom_changed`
- `no_relevant_change`
- `interaction_error`
- `external_navigation_detected`
- `external_navigation_ignored`
- `returned_to_observed_site`

## Comparison Output

`npm run compare` returns a separate comparison JSON with:

- `summary.leftElements` and `summary.rightElements`
- `summary.commonElements`
- `summary.onlyLeft`
- `summary.onlyRight`
- `summary.leftStateChanges`
- `summary.rightStateChanges`
- `onlyLeft`, `onlyRight`, and `common` element lists based on semantic signatures
