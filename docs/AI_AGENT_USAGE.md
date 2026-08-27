# AI Agent Usage

This project should be treated as a perception layer for web testing agents.

## Recommended Agent Flow

1. Call the CLI or MCP `map_web_page` tool with a public URL.
2. Read `currentState.elements`, `actionsAvailable`, `stateChanges`, and `explorationGraph`.
3. Use `explorationGraph.states`, `elements`, `interactions`, `edges`, and `attempts` to avoid repeating known paths and controls.
4. Choose exploratory test goals from `testCandidates` and the graph frontier.
5. Generate Playwright tests using `suggestedPlaywrightSelector` first.
6. Use CSS/XPath only as fallback.

For passive real-time observation without Playwright:

1. Configure the browser executable in `config/browser-paths.json` or set `CHROME_PATH`/`EDGE_PATH`.
2. Start Chromium with `npm run observer:chromium -- --url <target-url>`.
3. Start `npm run observer:watch -- --url <target-url> --output artifacts/cdp-map.json`.
4. Keep `pollIntervalMs` at 500 ms unless the experiment requires another cadence.
5. Let the human tester interact with the site.
6. Read the live JSON with `source: "chromium-cdp"`.
7. Read `explorationGraph` to inspect state transitions, element memory, `history`, and `coverage`.
8. Treat `decisions` and `decisionTree` as the action/history projection; do not confuse it with the state graph.
9. Use `backtracks` and `replayPathStateIds` to plan recovery without deleting prior evidence.
10. Use `compare_mapping_outputs` or `npm run compare` to compare it with a Playwright run.

## What Agents Should Not Do

- Do not blindly click elements marked dangerous or absent from `actionsAvailable`.
- Do not use raw classes as the first locator choice.
- Do not assume the JSON proves accessibility compliance.
- Do not treat this PoC as a security scanner.
- Do not assume the CDP observer executed any action; it is passive in v1.
- Do not treat `manual` or `passive` graph records as automated execution evidence.

## Good Test Ideas from the JSON

- Verify primary navigation links are visible and enabled.
- Verify modals open and close.
- Verify tabs change selected state.
- Verify expandable menus reveal new actions.
- Verify forms expose labels and validation messages.
- Verify list/table contents update after filters or safe controls.

## Coding Agent Notes

- Keep JSON backwards-compatible when possible.
- Add fields instead of renaming fields.
- Add tests for every change in selector priority or safety filtering.
- Keep screenshots optional because MCP responses should stay compact.
- Keep CDP observer changes independent from Playwright imports and APIs.
