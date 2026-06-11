# Exploration Policy

The automatic explorer is conservative by default.

This policy applies to the Playwright engine. The CDP observer is passive in v1 and does not execute clicks or form submissions.

## Limits

- Default max interactions: 8.
- Default depth: 1.
- Default timeout: 30 seconds.
- A state hash is remembered to avoid repeated loops.

## Candidate Actions

The explorer prefers:

- Tabs.
- Buttons that are not submit-like.
- Menu toggles.
- Same-origin links.
- Summary/details controls.
- Elements with `aria-expanded`.

The explorer avoids:

- Text inputs and editable fields.
- Submit buttons unless clearly search/filter related.
- External links.
- Disabled or hidden elements.
- Elements with dangerous labels.

## Dangerous Terms

The block list includes English and Portuguese terms for deletion, purchase, payment, checkout, confirmation, finalization, sending forms, logout, irreversible actions, and destructive admin operations.

## Future Hardening

- Per-domain allowlists and denylists.
- Human approval before high-risk clicks.
- App-specific route policies.
- Network request classification before click.
- Replay/rollback support through isolated browser contexts.
- Optional observer-side warnings when the human tester interacts with high-risk controls.
