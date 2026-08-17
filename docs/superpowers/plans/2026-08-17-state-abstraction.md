# State abstraction and equivalence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Implement the version 0.1 canonical state representation and deterministic state equivalence defined in `docs/GRAPH_MODEL.md`, then use it as the source of the existing `PageState.domHash`.

**Architecture:** Add a pure `state-abstraction` module that converts the observable parts of a `PageState` into a deterministic canonical signature. The module will normalize routes, semantic element data, accessibility text, and known volatile tokens; it will exclude unstable locator and geometry data from identity. `change-detector.ts` will delegate hash generation to this module without changing the public `createStateHash` API used by Playwright, CDP, and extension observers.

**Tech Stack:** TypeScript, Vitest, existing `PageState`/`MappedElement` types, existing `hashString` helper.

## Global Constraints

- Keep the graph and memory layer out of scope; this plan implements only state abstraction and equivalence.
- Preserve the current `createStateHash(state)` API and all existing mapper, watcher, and observer output fields.
- Prefer semantic selectors and accessibility fields over DOM IDs, CSS classes, coordinates, and generated locator strings.
- Do not persist raw form values; represent editable values only by coarse empty/non-empty state.
- Keep the CDP observer independent from Playwright.
- Do not add OpenAI API calls or external model dependencies.
- Use TDD: each production behavior must be introduced after a focused test has failed for the expected reason.
- Record implementation decisions and evolution in `docs/GRAPH_MODEL.md`.

---

### Task 1: Specify the canonical state API through failing tests

**Files:**
- Create: `tests/state-abstraction.test.ts`
- Modify: `src/core/types.ts:102-112` to add optional stability metadata

**Interfaces:**
- Consumes: `PageState` and `MappedElement` fixtures already used by `tests/change-detector.test.ts`.
- Produces: the test-defined API `canonicalizeState(observation)` and `areEquivalentStates(left, right)` for Task 2.

- [x] **Step 1: Add the first failing behavior test**

Create `tests/state-abstraction.test.ts` with a local fixture helper and this behavior:

~~~typescript
import { describe, expect, it } from "vitest";
import { areEquivalentStates, canonicalizeState } from "../src/core/state-abstraction.js";
import type { MappedElement, PageState } from "../src/core/types.js";

function element(partial: Partial<MappedElement> = {}): MappedElement {
  return {
    elementId: "volatile-element-id",
    tag: "button",
    text: "Open menu",
    role: "button",
    accessibleName: "Open menu",
    id: "generated-9f6c",
    className: "css-hash-4a1b",
    suggestedCssSelector: "button:nth-of-type(1)",
    xpath: "/html/body/button[1]",
    position: { x: 10, y: 20, width: 80, height: 30 },
    visible: true,
    clickable: true,
    editable: false,
    enabled: true,
    state: {},
    attributes: {},
    ...partial
  };
}

function state(partial: Partial<PageState> = {}): PageState {
  return {
    capturedAt: "2026-08-17T12:00:00.000Z",
    url: "https://example.com/dashboard?utm_source=test",
    title: "Dashboard",
    domHash: "unused-in-fixture",
    ariaSnapshot: '- button "Open menu" [ref=e9f6c]',
    mutationCount: 3,
    elements: [element()],
    ...partial
  };
}

describe("state abstraction", () => {
  it("ignores generated ids, geometry, tracking parameters, and accessibility refs", () => {
    const left = state();
    const right = state({
      capturedAt: "2026-08-17T12:00:03.000Z",
      url: "https://example.com/dashboard?utm_campaign=other&utm_source=changed",
      ariaSnapshot: '- button "Open menu" [ref=another-ref]',
      mutationCount: 42,
      elements: [
        element({
          elementId: "another-volatile-id",
          id: "generated-a1e2",
          className: "css-hash-9b20",
          suggestedCssSelector: "button:nth-of-type(3)",
          xpath: "/html/body/div[3]/button",
          position: { x: 140, y: 220, width: 80, height: 30 }
        })
      ]
    });

    expect(areEquivalentStates(left, right)).toBe(true);
    expect(canonicalizeState(left).key).toBe(canonicalizeState(right).key);
  });
});
~~~

- [x] **Step 2: Run the focused test and verify the expected failure**

Run:

~~~powershell
npm.cmd test -- tests/state-abstraction.test.ts
~~~

Expected: FAIL because `src/core/state-abstraction.ts` does not exist yet. If the failure is a fixture or import error unrelated to the missing module, correct the test before writing production code.

- [x] **Step 3: Add the remaining behavior tests**

Append tests for these exact behaviors:

~~~typescript
it("distinguishes a meaningful route change", () => {
  expect(areEquivalentStates(state(), state({ url: "https://example.com/settings" }))).toBe(false);
});

it("distinguishes a modal or expanded control state", () => {
  const closed = state({ elements: [element({ state: { expanded: false } })] });
  const open = state({
    elements: [
      element({ state: { expanded: true } }),
      element({ role: "dialog", context: "modal", text: "Account settings", accessibleName: "Account settings" })
    ]
  });

  expect(areEquivalentStates(closed, open)).toBe(false);
});

it("is independent of element collection order", () => {
  const first = state({ elements: [element({ accessibleName: "A" }), element({ accessibleName: "B" })] });
  const second = state({ elements: [element({ accessibleName: "B" }), element({ accessibleName: "A" })] });

  expect(areEquivalentStates(first, second)).toBe(true);
});

it("normalizes timestamps and UUIDs without normalizing meaningful numbers", () => {
  const first = state({ elements: [element({ text: "Updated 2026-08-17T12:00:00.000Z · id 550e8400-e29b-41d4-a716-446655440000" })] });
  const second = state({ elements: [element({ text: "Updated 2026-08-18T09:30:00.000Z · id 6ba7b810-9dad-11d1-80b4-00c04fd430c8" })] });
  const different = state({ elements: [element({ text: "Page 2" })] });

  expect(areEquivalentStates(first, second)).toBe(true);
  expect(areEquivalentStates(first, different)).toBe(false);
});

it("marks an unstable observation as ineligible for graph insertion", () => {
  const unstable = state({ stability: "unstable" });

  expect(canonicalizeState(unstable).eligibleForGraph).toBe(false);
});
~~~

- [x] **Step 4: Run the complete focused file and confirm it fails for the missing implementation**

Run:

~~~powershell
npm.cmd test -- tests/state-abstraction.test.ts
~~~

Expected: unresolved `state-abstraction` imports, not assertion failures caused by incorrect fixtures.

---

### Task 2: Implement deterministic canonicalization and equivalence

**Files:**
- Create: `src/core/state-abstraction.ts`
- Modify: `src/core/types.ts:102-112`
- Test: `tests/state-abstraction.test.ts`

**Interfaces:**
- Consumes: `PageState` observations and the failing tests from Task 1.
- Produces:
  - `STATE_CANONICALIZATION_VERSION: "0.1"`
  - `StateStability = "stable" | "unstable" | "unknown"`
  - `CanonicalState` with `version`, `key`, `signature`, `stable`, and `eligibleForGraph`
  - `canonicalizeState(observation): CanonicalState`
  - `areEquivalentStates(left, right): boolean`

- [x] **Step 1: Add optional stability metadata**

In `src/core/types.ts`, add:

~~~typescript
export type StateStability = "stable" | "unstable" | "unknown";
~~~

Add `stability?: StateStability` to `PageState`. Keep it optional so current Playwright, CDP, and extension payloads remain compatible.

- [x] **Step 2: Implement route and text normalization**

In `src/core/state-abstraction.ts`, implement pure helpers that:

- normalize URLs with `new URL`;
- preserve origin, pathname, meaningful query parameters, and hash;
- remove only `utm_*`, `fbclid`, `gclid`, `mc_cid`, and `mc_eid`;
- sort retained query parameters by name and value;
- collapse whitespace and trim text;
- replace ISO timestamps and UUIDs with `<timestamp>` and `<uuid>`;
- leave ordinary meaningful numbers unchanged;
- use trimmed input as a deterministic fallback when URL parsing fails.

- [x] **Step 3: Implement canonical element signatures**

Include only semantic observable fields:

~~~typescript
type CanonicalElement = {
  tag: string;
  role: string;
  accessibleName: string;
  text: string;
  context: string;
  type: string;
  visible: boolean;
  clickable: boolean;
  editable: boolean;
  enabled: boolean;
  state: {
    checked?: boolean;
    selected?: boolean;
    expanded?: boolean;
    pressed?: boolean;
    current?: string | boolean;
    disabled?: boolean;
    valueState?: "empty" | "non-empty";
    selectedText?: string;
  };
  attributes: Record<string, string>;
};
~~~

Apply these rules:

- exclude `elementId`, `id`, `className`, position, XPath, CSS selectors, suggested Playwright selectors, and arbitrary attributes;
- retain only `data-testid`, `data-test`, `data-qa`, `name`, `placeholder`, and normalized `href`;
- normalize `valueLength` to `empty` or `non-empty`, never the raw length;
- normalize all text-like fields;
- sort attributes and canonical elements deterministically;
- preserve duplicate elements.

- [x] **Step 4: Implement the canonical signature and key**

Use:

~~~typescript
type CanonicalStateSignature = {
  route: string;
  title: string;
  elements: CanonicalElement[];
  ariaSnapshot: string;
};
~~~

Normalize the accessibility snapshot by collapsing whitespace and replacing the same known volatile tokens. Hash `JSON.stringify(signature)` with the existing `hashString` helper from `src/core/selectors.ts`.

Return:

~~~typescript
type CanonicalState = {
  version: "0.1";
  key: string;
  signature: CanonicalStateSignature;
  stable: boolean;
  eligibleForGraph: boolean;
};
~~~

Set `stable` and `eligibleForGraph` to false only when `observation.stability === "unstable"`. Unknown stability remains eligible in version 0.1 because current capture engines do not yet provide a complete stabilization signal.

- [x] **Step 5: Implement equivalence**

Implement:

~~~typescript
export function areEquivalentStates(left: PageState, right: PageState): boolean {
  return canonicalizeState(left).key === canonicalizeState(right).key;
}
~~~

Do not use graph eligibility as part of equality; eligibility controls future graph insertion.

- [x] **Step 6: Run focused tests and verify green**

Run:

~~~powershell
npm.cmd test -- tests/state-abstraction.test.ts
~~~

Expected: all state-abstraction tests pass.

---

### Task 3: Use canonical state identity in the existing hash API

**Files:**
- Modify: `src/core/change-detector.ts:4-16`
- Test: `tests/change-detector.test.ts`
- Test: `tests/state-abstraction.test.ts`

**Interfaces:**
- Consumes: `canonicalizeState` from Task 2.
- Produces: existing `createStateHash` behavior backed by versioned canonicalization; no caller signature changes.

- [x] **Step 1: Add a regression test before changing production code**

In `tests/change-detector.test.ts`, add one test asserting that two semantically equal states with different generated IDs, geometry, and tracking parameters have equal `createStateHash` values. Add a second assertion that a changed modal or expanded state produces a different hash.

- [x] **Step 2: Run the regression test and verify the expected failure**

Run:

~~~powershell
npm.cmd test -- tests/change-detector.test.ts
~~~

Expected: the new semantic-stability assertion fails because `createStateHash` still uses the old raw signature.

- [x] **Step 3: Delegate `createStateHash` to the canonicalizer**

Replace the current element-signature implementation with:

~~~typescript
import { canonicalizeState } from "./state-abstraction.js";

export function createStateHash(state: Pick<PageState, "url" | "title" | "elements" | "ariaSnapshot">): string {
  return canonicalizeState(state).key;
}
~~~

Keep `detectStateChange`, `hasRelevantChange`, and their public signatures unchanged.

Use the canonical route in `hasRelevantChange` and `classifyChange` so tracking-only URL differences do not create false exploration transitions. Add the regression assertion that `hasRelevantChange(first, second)` is false and that the change type is `no_relevant_change`.

- [x] **Step 4: Run focused tests**

Run:

~~~powershell
npm.cmd test -- tests/state-abstraction.test.ts tests/change-detector.test.ts
~~~

Expected: all focused tests pass with no unrelated failures.

---

### Task 4: Document the implementation decision and verify the repository

**Files:**
- Modify: `docs/GRAPH_MODEL.md` evolution log and decision records
- Modify: `docs/OUTPUT_SCHEMA.md` only if `stability` is exposed in generated output

**Interfaces:**
- Consumes: passing implementation and test results from Tasks 1–3.
- Produces: traceability from the formal definition to source files and tests.

- [x] **Step 1: Add implementation traceability**

Append an evolution-log entry to `docs/GRAPH_MODEL.md` stating that version 0.1 canonicalization was implemented, list changed files, and record that exact canonical equality is now used by `createStateHash`.

- [x] **Step 2: Update the output schema only when required**

Do not add `stability` to `docs/OUTPUT_SCHEMA.md` unless a mapper actually populates the field. The type may remain optional and internal during this task.

- [x] **Step 3: Run full verification**

Run:

~~~powershell
npm.cmd run typecheck
npm.cmd test
~~~

Expected: both commands exit with code 0 and Vitest reports no failed tests.

- [x] **Step 4: Inspect the final diff**

Run:

~~~powershell
git diff --check
git status --short
git diff --stat
~~~

Confirm that only the planned state-abstraction source, tests, and documentation files changed.

- [x] **Step 5: Record verification evidence**

Add the verification date and commands to the implementation entry in `docs/GRAPH_MODEL.md`. Do not claim graph-memory support; this plan ends at canonical state identity.
