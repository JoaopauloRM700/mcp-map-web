# Graph Visualizer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a local interactive viewer that demonstrates the exploration graph produced by every internal mapping path.

**Architecture:** Keep the persisted `ExplorationGraph` unchanged and add a pure TypeScript adapter for a browser-safe view model. Serve a dependency-free HTML/SVG viewer through a small Node HTTP server that reloads the input JSON on every API request, so watch-mode files can be followed live. The browser renders deterministic depth-based positions and provides inspection, filtering, zoom, and pan.

**Tech Stack:** TypeScript, Node `http` and filesystem APIs, HTML, CSS, browser SVG, Vitest, Playwright for browser verification.

**Spec:** `docs/GRAPH_VISUALIZER.md`

## Global Constraints

- Support `MapResult` JSON and direct `ExplorationGraph` JSON inputs.
- Keep the JSON output as the reproducible source of truth.
- Support `automated`, `manual`, and `passive` provenance in the view.
- Do not add a CDN, frontend framework, or dependency required at runtime.
- Preserve privacy: render only data already present in the graph contract.
- Use TDD for production behavior changes.
- Keep only internal mapping paths in scope; do not add an official `@playwright/mcp` adapter.

---

### Task 1: Add the graph view model adapter

**Files:**
- Create: `src/visualizer/graph-view-model.ts`
- Test: `tests/graph-view-model.test.ts`

**Interfaces:**
- Consumes: `ExplorationGraph` from `src/core/exploration-graph.ts`.
- Produces: `buildGraphViewModel(graph): GraphViewModel` for the HTTP endpoint and browser.

- [x] **Step 1: Write the failing model test**

Create a graph session with a root state, an observed state, and a failed action attempt. Assert that the adapter exposes state summaries, provenance, outcomes, element summaries, attempts, and counts without changing the graph.

- [x] **Step 2: Run the focused test and verify RED**

Run:

```bash
npx vitest run tests/graph-view-model.test.ts
```

Expected: failure because `buildGraphViewModel` does not exist.

- [x] **Step 3: Implement the minimal adapter**

Define serializable `GraphViewModel`, `GraphViewNode`, `GraphViewLink`, `GraphViewAttempt`, `GraphViewInteraction`, and `GraphViewElement` types. Convert graph records into sorted arrays, resolve edge attempt status, derive state routes/titles/elements, and apply safe fallbacks for missing origins or labels.

- [x] **Step 4: Run the focused test and verify GREEN**

Run:

```bash
npx vitest run tests/graph-view-model.test.ts
```

Expected: the focused model test passes.

### Task 2: Add the local graph viewer server and CLI

**Files:**
- Create: `src/visualizer/server.ts`
- Create: `src/graph-viewer.ts`
- Modify: `package.json`
- Test: `tests/graph-viewer-server.test.ts`

**Interfaces:**
- Consumes: a JSON input path and `buildGraphViewModel`.
- Produces: `createGraphViewerServer({ inputPath, host?, port? })`, `/api/graph`, and `npm run graph:view`.

- [x] **Step 1: Write the failing server test**

Start the server on port `0` against a temporary JSON file, request `/api/graph`, and assert that the response contains the derived session and node/link counts. Also assert that the HTML route returns the viewer shell.

- [x] **Step 2: Run the focused test and verify RED**

Run:

```bash
npx vitest run tests/graph-viewer-server.test.ts
```

Expected: failure because the server factory and public viewer files do not exist.

- [x] **Step 3: Implement the server and CLI**

Serve `index.html`, `styles.css`, and `app.js` from `src/visualizer/public/`. Parse either a top-level `explorationGraph` or a direct graph, return a fresh view model from `/api/graph`, set no-cache headers, and close cleanly from tests and SIGINT/SIGTERM in the CLI. Add the `graph:view` package script and argument help.

- [x] **Step 4: Run the focused test and verify GREEN**

Run:

```bash
npx vitest run tests/graph-viewer-server.test.ts
```

Expected: the server test passes.

### Task 3: Build the interactive SVG interface

**Files:**
- Create: `src/visualizer/public/index.html`
- Create: `src/visualizer/public/styles.css`
- Create: `src/visualizer/public/app.js`

**Interfaces:**
- Consumes: `/api/graph` payloads and optional JSON files selected in the browser.
- Produces: visible graph, inspector, filters, legend, live refresh, zoom, and pan.

- [x] **Step 1: Implement the viewer shell and graph rendering**

Create the compact analysis workspace: header counters, filter bar, SVG canvas, inspector, and legend. Render state nodes by depth, directed edges with origin colors and outcome styles, and safe text through DOM APIs.

- [x] **Step 2: Implement inspection and interaction controls**

Selecting a node shows route, title, depth, visits, frontier status, elements, outgoing transitions, and related interactions. Selecting an edge shows action label, selector, origin, outcome, status, and event type. Add search, origin/outcome filters, fit, zoom, pan, and local JSON file loading.

- [x] **Step 3: Implement live refresh and empty/error states**

Poll `/api/graph` without cache, retain the selected ID when possible, and show an explicit message when the file is missing, invalid, or has no graph.

### Task 4: Document and verify the user workflow

**Files:**
- Modify: `README.md`
- Modify: `docs/OUTPUT_SCHEMA.md`
- Modify: `docs/ARCHITECTURE.md`

- [x] **Step 1: Document the command and visual semantics**

Explain how to view active, watch, CDP, and extension JSONs and document the provenance colors and the fact that failed attempts are inspected but not drawn as transitions.

- [x] **Step 2: Run static verification**

Run:

```bash
npm run typecheck
npm test
git diff --check
```

Expected: typecheck, all tests, and whitespace checks pass.

- [x] **Step 3: Run the viewer and verify it in a browser**

Run the viewer against a representative JSON, inspect the page at desktop and mobile sizes, click a node and edge, exercise filters and fit/zoom, and confirm the SVG is nonblank and the inspector updates.

- [x] **Step 4: Update the plan status**

Mark completed tasks only after the corresponding evidence is available.
