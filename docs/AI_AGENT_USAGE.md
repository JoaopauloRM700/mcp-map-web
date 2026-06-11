# AI Agent Usage

This project should be treated as a perception layer for web testing agents.

## Recommended Agent Flow

1. Call the CLI or MCP `map_web_page` tool with a public URL.
2. Read `currentState.elements`, `actionsAvailable`, and `stateChanges`.
3. Choose exploratory test goals from `testCandidates`.
4. Generate Playwright tests using `suggestedPlaywrightSelector` first.
5. Use CSS/XPath only as fallback.

For passive real-time observation without Playwright:

1. Start Chromium with `npm run observer:chromium -- --url <target-url>`.
2. Start `npm run observer:watch -- --url <target-url> --output artifacts/cdp-map.json`.
3. Keep `pollIntervalMs` at 500 ms unless the experiment requires another cadence.
4. Let the human tester interact with the site.
5. Read the live JSON with `source: "chromium-cdp"`.
6. Use `compare_mapping_outputs` or `npm run compare` to compare it with a Playwright run.

## What Agents Should Not Do

- Do not blindly click elements marked dangerous or absent from `actionsAvailable`.
- Do not use raw classes as the first locator choice.
- Do not assume the JSON proves accessibility compliance.
- Do not treat this PoC as a security scanner.
- Do not assume the CDP observer executed any action; it is passive in v1.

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
