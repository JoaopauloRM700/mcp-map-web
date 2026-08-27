# Architecture

The PoC is split into a reusable mapping core plus CLI/MCP entrypoints. It has four internal collection paths for academic comparison:

- Playwright engine: active browser automation and exploration.
- Playwright watch: passive observation of a visible browser controlled by the project.
- Chromium CDP observer: passive real-time observation without Playwright.
- Browser extension observer: passive observation of a user's browser.

## Components

- `src/core/mapper.ts`: orchestrates browser launch, navigation, state capture, exploration, and final JSON assembly.
- `src/core/exploration-graph.ts`: stores session-scoped state nodes, transition edges, action attempts, frontiers, cycles, predecessor paths, element memory, page exploration records, functionality memory, verification checks, decisions, history, backtracks, and coverage projections.
- `src/core/functionality.ts`: derives stable page-scoped functionality candidates from mapped elements without claiming that their behavior is correct.
- `src/core/graph-session.ts`: adapts automated actions and manual/passive observations to the common graph contract and maintains the ordered decision-history tree.
- `src/core/extractor.ts`: reads the page and returns visible/interface elements with metadata.
- `src/core/selectors.ts`: builds robust Playwright selector suggestions.
- `src/core/safety.ts`: blocks dangerous or high-risk actions.
- `src/core/explorer.ts`: chooses safe click candidates, clicks a limited number, records state changes, and updates the session exploration graph.
- `src/core/change-detector.ts`: compares page states and classifies context changes.
- `src/cli.ts`: terminal interface.
- `src/mcp-server.ts`: MCP stdio server exposing `map_web_page`.
- `src/observer/cdp-watcher.ts`: connects to a Chromium CDP endpoint and captures live page states.
- `src/observer/comparison.ts`: comparison helpers for Playwright and extension outputs.
- `src/observer-watch.ts`: terminal interface for CDP live observation.
- `src/observer-chromium.ts`: opens Chrome, Edge, or Chromium with `--remote-debugging-port`.
- `src/compare.ts`: terminal interface for comparing mapping JSON files.
- `docs/GRAPH_MODEL.md`: formal specification of the observation graph, state equivalence, and cross-source memory contract.
- `src/visualizer/graph-view-model.ts`: read-only projection of graph memory for the browser.
- `src/visualizer/server.ts`: local HTTP server that reloads the input JSON per request.
- `src/visualizer/public/`: dependency-free SVG viewer with filters and an inspector.

## Data Flow

```mermaid
flowchart LR
  A["CLI or MCP input"] --> B["Mapper"]
  B --> C["Playwright browser"]
  C --> D["Extractor"]
  D --> E["Initial page state"]
  E --> F["Safe explorer"]
  F --> G["Change detector"]
  F --> I["Graph session and memory"]
  G --> H["Final JSON"]
  I --> H
```

The graph viewer consumes that serialized result separately:

1. `graph:view` receives an input path and starts the local viewer server.
2. `/api/graph` reads the current JSON and derives a browser-safe view model.
3. The browser renders states by graph depth or the ordered decision tree and keeps the selected state, transition, functionality, or decision in an inspector.
4. Polling makes changes visible while the input file is being updated by `watch` or the extension observer.

## CDP Observer Flow

```mermaid
flowchart LR
  A["observer:chromium"] --> B["Chromium with CDP port"]
  B --> C["observer:watch"]
  C --> D["Runtime.evaluate DOM snapshots"]
  D --> E["CDP mapping JSON"]
  E --> F["Graph session and memory"]
  F --> H["Comparison report"]
  G["Playwright mapping JSON"] --> H
```

## Design Choices

- The mapper owns browser lifecycle so CLI and MCP behave consistently.
- The extractor returns structured element records instead of raw HTML.
- The explorer uses CSS/XPath only for execution, but the JSON suggests more robust locators for future tests.
- Every internal path emits a session graph when it has an initial state. The graph stores states, transitions, failed or observed attempts, frontiers, cycles, aggregated element memory, interaction records, page exploration status, functionality records, verification checks, decisions, an append-only history, backtracks, and coverage projections.
- A page begins as `in_progress`. When navigation moves away from it, its last status is persisted as `explored` only when all discovered functionalities were verified; otherwise it is `partially_explored`. The destination page receives its own `in_progress` record.
- Active Playwright actions are marked `automated`; Playwright watch and extension events are marked `manual`; CDP snapshots and non-causal page changes are marked `passive`. This distinction prevents passive observation from being reported as automated execution.
- `src/core/graph-session.ts` gives future intelligent agents a stable memory boundary. The current active policy remains sequential safe-candidate execution, while policy decisions, alternatives, and logical backtracking have explicit storage contracts.
- The change detector uses several weak signals together: URL, title, element hash, ARIA snapshot, mutation count, and element diffs.
- The CDP observer is intentionally non-automating: it records page state and selected human DOM events while a human interacts, but does not execute clicks. A browser adapter is still required for confirmed replay/backtracking.
- The browser extension collector records interaction event metadata and snapshots. Non-sensitive input text is configurable; sensitive values and incremental input data are masked at capture and collector boundaries.
- The CDP watcher writes the same agent-friendly `MapResult` shape with `source: "chromium-cdp"` so results can be compared with `source: "playwright"`.
- Interaction memory is append-only and ordered by `sequence`. It preserves click type and area, pointer coordinates, keyboard metadata, input lengths/values according to the capture policy, and an event trace associated with active actions.

## Out of Scope for v1

- Authenticated flows.
- Payment or purchase flows.
- Full visual diffing.
- Closed Shadow DOM support.
- Automatically generating final Playwright test specs.
