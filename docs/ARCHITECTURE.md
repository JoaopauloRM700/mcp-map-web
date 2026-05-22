# Architecture

The PoC is split into a reusable mapping core plus two entrypoints: CLI and MCP.

## Components

- `src/core/mapper.ts`: orchestrates browser launch, navigation, state capture, exploration, and final JSON assembly.
- `src/core/extractor.ts`: reads the page and returns visible/interface elements with metadata.
- `src/core/selectors.ts`: builds robust Playwright selector suggestions.
- `src/core/safety.ts`: blocks dangerous or high-risk actions.
- `src/core/explorer.ts`: chooses safe click candidates, clicks a limited number, and records state changes.
- `src/core/change-detector.ts`: compares page states and classifies context changes.
- `src/cli.ts`: terminal interface.
- `src/mcp-server.ts`: MCP stdio server exposing `map_web_page`.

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

## Design Choices

- The mapper owns browser lifecycle so CLI and MCP behave consistently.
- The extractor returns structured element records instead of raw HTML.
- The explorer uses CSS/XPath only for execution, but the JSON suggests more robust locators for future tests.
- The change detector uses several weak signals together: URL, title, element hash, ARIA snapshot, mutation count, and element diffs.

## Out of Scope for v1

- Authenticated flows.
- Payment or purchase flows.
- Full visual diffing.
- Closed Shadow DOM support.
- Automatically generating final Playwright test specs.
