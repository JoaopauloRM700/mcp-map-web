# AI Agent Usage

This project should be treated as a perception layer for web testing agents.

## Recommended Agent Flow

1. Call the CLI or MCP `map_web_page` tool with a public URL.
2. Read `currentState.elements`, `actionsAvailable`, and `stateChanges`.
3. Choose exploratory test goals from `testCandidates`.
4. Generate Playwright tests using `suggestedPlaywrightSelector` first.
5. Use CSS/XPath only as fallback.

## What Agents Should Not Do

- Do not blindly click elements marked dangerous or absent from `actionsAvailable`.
- Do not use raw classes as the first locator choice.
- Do not assume the JSON proves accessibility compliance.
- Do not treat this PoC as a security scanner.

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
