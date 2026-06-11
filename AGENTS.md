# AGENTS.md

This repository is a TypeScript proof of concept for mapping dynamic web interfaces with Playwright and exposing that mapping through a CLI and an MCP server.

## Working Rules

- Prefer small, focused changes. Keep the mapper, extractor, explorer, and MCP wrapper separate.
- Do not add OpenAI API calls to this PoC. The output JSON is the perception layer for a future test agent.
- Do not add login, credential handling, or payment/order flows unless a future task explicitly expands the scope.
- Keep exploration conservative. Never weaken the dangerous-action filters without adding tests.
- Favor accessible selectors first: test id, role/name, label, placeholder, text, then stable id, CSS, and XPath fallback.
- Keep the CDP observer independent from Playwright. It must use the Chromium DevTools Protocol and local open-source code only.

## Commands

- Install dependencies: `npm install`
- Run mapper: `npm run map -- --url https://example.com --max-interactions 8 --depth 1 --screenshots false`
- Run live watch mode: `npm run watch -- --url https://example.com`
- External watch policy defaults to `ignore`: same-origin tabs are followed, external tabs/routes are recorded but not mapped.
- Watch mode writes a live JSON, a same-name `.log`, and per-URL map files under `pages/` by default.
- Run MCP server: `npm run mcp`
- Open observed Chromium with CDP: `npm run observer:chromium -- --url https://example.com`
- Run CDP live watch: `npm run observer:watch -- --url https://example.com --output artifacts/cdp-map.json --poll-interval-ms 500`
- Compare Playwright and CDP outputs: `npm run compare -- --playwright artifacts/map.json --cdp artifacts/cdp-map.json`
- Type-check: `npm run typecheck`
- Unit tests: `npm test`
- Browser integration test: `RUN_BROWSER_TESTS=1 npm run test:browser`
- MCP integration test: `RUN_MCP_TESTS=1 vitest run tests/mcp-server.integration.test.ts`

On Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm.ps1`.

## Review Guidance

- Check that generated JSON stays structured and agent-friendly.
- Check that selectors are robust enough for Playwright tests, not just DOM scraping.
- Check that automatic clicks cannot trigger destructive actions.
- If CodeRabbit is available, initialize Git first and run CodeRabbit after the first meaningful diff.

## Documentation Map

- `README.md`: user-facing setup and explanation.
- `docs/ARCHITECTURE.md`: component-level architecture.
- `docs/OUTPUT_SCHEMA.md`: JSON contract.
- `docs/EXPLORATION_POLICY.md`: safety and exploration rules.
- `docs/AI_AGENT_USAGE.md`: how coding/test agents should consume this PoC.
- `docs/EXTENSION_OBSERVER.md`: legacy notes for the earlier extension observer experiment.
