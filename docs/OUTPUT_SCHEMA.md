# Output Schema

The mapper returns one JSON object designed for an exploratory testing agent.

## Top-Level Fields

- `url`: requested URL.
- `analyzedAt`: ISO timestamp.
- `initialState`: first mapped state after page load.
- `actionsAvailable`: safe actions found in the current page model.
- `stateChanges`: timeline of relevant changes found during exploration.
- `currentState`: latest mapped state.
- `testCandidates`: ranked elements worth testing.
- `artifacts`: generated screenshots or other files.
- `logs`: process logs and recoverable errors.

In watch mode, the CLI also writes a text log beside the main JSON output and a per-URL map index under `pages/index.json`.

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
