# Architecture

The PoC is split into a reusable mapping core plus CLI/MCP entrypoints. It now has two mapping engines for academic comparison:

- Playwright engine: active browser automation and exploration.
- Chromium CDP observer: passive real-time observation without Playwright.

## Components

- `src/core/mapper.ts`: orchestrates browser launch, navigation, state capture, exploration, and final JSON assembly.
- `src/core/exploration-graph.ts`: stores session-scoped state nodes, transition edges, action attempts, frontiers, cycles, and predecessor paths.
- `src/core/extractor.ts`: reads the page and returns visible/interface elements with metadata.
- `src/core/selectors.ts`: builds robust Playwright selector suggestions.
- `src/core/safety.ts`: blocks dangerous or high-risk actions.
- `src/core/explorer.ts`: chooses safe click candidates, clicks a limited number, and records state changes.
- `src/core/change-detector.ts`: compares page states and classifies context changes.
- `src/cli.ts`: terminal interface.
- `src/mcp-server.ts`: MCP stdio server exposing `map_web_page`.
- `src/observer/cdp-watcher.ts`: connects to a Chromium CDP endpoint and captures live page states.
- `src/observer/comparison.ts`: comparison helpers for Playwright and extension outputs.
- `src/observer-watch.ts`: terminal interface for CDP live observation.
- `src/observer-chromium.ts`: opens Chrome, Edge, or Chromium with `--remote-debugging-port`.
- `src/compare.ts`: terminal interface for comparing mapping JSON files.
- `docs/GRAPH_MODEL.md`: formal specification of the observation graph and state equivalence used by the future memory layer.

## Data Flow

```mermaid
flowchart LR
  A["CLI or MCP input"] --> B["Mapper"]
  B --> C["Playwright browser"]
  C --> D["Extractor"]
  D --> E["Initial page state"]
  E --> F["Safe explorer"]
  F --> G["Change detector"]
  G --> H["Final JSON"]
```

## CDP Observer Flow

```mermaid
flowchart LR
  A["observer:chromium"] --> B["Chromium with CDP port"]
  B --> C["observer:watch"]
  C --> D["Runtime.evaluate DOM snapshots"]
  D --> E["CDP mapping JSON"]
  E --> F["Comparison report"]
  G["Playwright mapping JSON"] --> F
```

## Design Choices

- The mapper owns browser lifecycle so CLI and MCP behave consistently.
- The extractor returns structured element records instead of raw HTML.
- The explorer uses CSS/XPath only for execution, but the JSON suggests more robust locators for future tests.
- The change detector uses several weak signals together: URL, title, element hash, ARIA snapshot, mutation count, and element diffs.
- The CDP observer is intentionally passive: it records the page state while a human interacts, but does not execute clicks.
- The CDP watcher writes the same agent-friendly `MapResult` shape with `source: "chromium-cdp"` so results can be compared with `source: "playwright"`.

## Out of Scope for v1

- Authenticated flows.
- Payment or purchase flows.
- Full visual diffing.
- Closed Shadow DOM support.
- Automatically generating final Playwright test specs.
