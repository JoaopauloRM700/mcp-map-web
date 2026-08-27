import fs from "node:fs/promises";
import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mapWebPage, watchWebPage } from "../src/core/mapper.js";

const shouldRun = process.env.RUN_BROWSER_TESTS === "1";

describe.skipIf(!shouldRun)("mapper browser integration", () => {
  let server: http.Server;
  let externalServer: http.Server;
  let url: string;
  let externalUrl: string;

  beforeAll(async () => {
    externalServer = http.createServer((_, response) => {
      response.setHeader("content-type", "text/html");
      response.end(`<!doctype html><html><body><h1>External Site</h1></body></html>`);
    });
    await new Promise<void>((resolve) => externalServer.listen(0, resolve));
    const externalAddress = externalServer.address();
    if (!externalAddress || typeof externalAddress === "string") throw new Error("Could not start external fixture server");
    externalUrl = `http://127.0.0.1:${externalAddress.port}/`;

    server = http.createServer((request, response) => {
      const shouldAutoUpdate = request.url?.includes("auto=1") ?? false;
      const shouldAutoClick = request.url?.includes("auto-click=1") ?? false;
      const shouldOpenPopup = request.url?.includes("popup=1") ?? false;
      const shouldOpenExternal = request.url?.includes("external=1") ?? false;
      const shouldNavigateExternal = request.url?.includes("external-same-tab=1") ?? false;
      response.setHeader("content-type", "text/html");
      if (request.url?.startsWith("/popup")) {
        response.end(`<!doctype html><html><body><main><h1>Same origin popup</h1><button>Popup action</button></main></body></html>`);
        return;
      }
      response.end(`<!doctype html>
        <html>
          <body>
            <header><button aria-expanded="false" id="menu">Menu</button></header>
            <main>
            <button id="open-modal">Open modal</button>
            <input id="name" aria-label="Name" />
            <input id="password" type="password" aria-label="Password" />
            <div id="modal-root"></div>
              <script>
                document.getElementById('open-modal').addEventListener('click', () => {
                  document.getElementById('modal-root').innerHTML = '<div role="dialog" aria-modal="true"><button>Close</button><p>Saved successfully</p></div>';
                });
                document.getElementById('menu').addEventListener('click', event => {
                  event.currentTarget.setAttribute('aria-expanded', 'true');
                });
                ${shouldAutoUpdate ? "setTimeout(() => { document.getElementById('modal-root').innerHTML = '<div role=\"status\">Auto update saved successfully</div>'; }, 1200);" : ""}
                ${shouldAutoClick ? "setTimeout(() => { document.getElementById('open-modal').click(); }, 1200);" : ""}
                ${request.url?.includes("input=1") ? "setTimeout(() => { const field = document.getElementById('name'); field.value = 'Typed value'; field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'Typed value' })); }, 1200);" : ""}
                ${request.url?.includes("secret-input=1") ? "setTimeout(() => { const field = document.getElementById('password'); field.value = 'secret value'; field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'secret value' })); }, 1200);" : ""}
                ${shouldOpenPopup ? "setTimeout(() => { window.open('/popup', '_blank'); }, 1200);" : ""}
                ${shouldOpenExternal ? `setTimeout(() => { window.open('${externalUrl}', '_blank'); }, 1200);` : ""}
                ${shouldNavigateExternal ? `setTimeout(() => { window.location.href = '${externalUrl}'; }, 1200);` : ""}
              </script>
            </main>
          </body>
        </html>`);
    });

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Could not start fixture server");
    url = `http://127.0.0.1:${address.port}/`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await new Promise<void>((resolve, reject) => externalServer.close((error) => (error ? reject(error) : resolve())));
  });

  it("maps a dynamic page and records changes", async () => {
    const result = await mapWebPage({
      url,
      maxInteractions: 2,
      depth: 1,
      screenshots: false,
      headless: true,
      timeoutMs: 10000
    });

    expect(result.initialState.elements.length).toBeGreaterThan(0);
    expect(result.stateChanges.length).toBeGreaterThan(0);
    expect(result.currentState.elements.some((item) => item.context === "modal" || item.role === "dialog")).toBe(true);
    expect(result.explorationGraph).toBeTruthy();
    expect(result.explorationGraph?.sessionId).toBe(result.sessionId);
    expect(Object.keys(result.explorationGraph?.attempts ?? {})).toHaveLength(result.stateChanges.length);
    expect(Object.keys(result.explorationGraph?.functionalities ?? {}).length).toBeGreaterThan(0);
    expect(result.explorationGraph?.coverage.verifiedFunctionalityIds.length).toBeGreaterThan(0);
  });

  it("watches a page and updates the mapping after DOM changes", async () => {
    const result = await watchWebPage({
      url: `${url}?auto=1`,
      maxInteractions: 0,
      depth: 0,
      screenshots: false,
      headless: true,
      timeoutMs: 10000,
      durationMs: 2600,
      pollIntervalMs: 500,
      outputPath: "artifacts/test-live-map.json"
    });

    expect(result.stateChanges.length).toBeGreaterThan(0);
    expect(result.currentState.elements.some((item) => /Saved successfully|Auto update/.test(item.text))).toBe(true);
    expect(result.explorationGraph).toBeDefined();
    expect(Object.keys(result.explorationGraph?.states ?? {})).toHaveLength(2);
    expect(Object.keys(result.explorationGraph?.edges ?? {})).toHaveLength(1);
    expect(Object.values(result.explorationGraph?.edges ?? {})[0].action.origin).toBe("passive");
    expect(Object.keys(result.explorationGraph?.elements ?? {}).length).toBeGreaterThan(1);
    expect(Object.keys(result.explorationGraph?.pageExplorations ?? {})).toHaveLength(1);
    expect(Object.values(result.explorationGraph?.pageExplorations ?? {})[0].status).toBe("in_progress");
    await expect(fs.readFile("artifacts/test-live-map.log", "utf8")).resolves.toContain("Initial mapping captured");
    const index = JSON.parse(await fs.readFile("artifacts/pages/index.json", "utf8")) as Record<string, unknown>;
    expect(index[`${url}?auto=1`]).toBeTruthy();
  });

  it("records an observed manual interaction in the watch graph", async () => {
    const result = await watchWebPage({
      url: `${url}?auto-click=1`,
      maxInteractions: 0,
      depth: 0,
      screenshots: false,
      headless: true,
      timeoutMs: 10000,
      durationMs: 2600,
      pollIntervalMs: 500
    });

    expect(result.explorationGraph).toBeDefined();
    expect(Object.values(result.explorationGraph?.interactions ?? {}).some((item) => item.eventType === "click")).toBe(true);
    expect(Object.values(result.explorationGraph?.edges ?? {}).some((edge) => edge.action.origin === "manual")).toBe(true);
    expect(result.explorationGraph?.functionalityChecks.some((check) => check.status === "verified")).toBe(true);
    expect(result.explorationGraph?.pageHistory.some((entry) => entry.type === "entered")).toBe(true);
    const click = Object.values(result.explorationGraph?.interactions ?? {}).find((item) => item.eventType === "click");
    expect(click?.sequence).toBeGreaterThan(0);
    expect(click?.metadata?.click).toMatchObject({ button: "left" });
    expect(click?.metadata?.click?.targetArea).toBeTruthy();
  });

  it("persists non-sensitive text input in the observed event trace", async () => {
    const result = await watchWebPage({
      url: `${url}?input=1`,
      maxInteractions: 0,
      depth: 0,
      screenshots: false,
      headless: true,
      timeoutMs: 10000,
      durationMs: 2600,
      pollIntervalMs: 500
    });

    const input = Object.values(result.explorationGraph?.interactions ?? {}).find((item) => item.eventType === "input");
    expect(input?.metadata?.input).toMatchObject({ value: "Typed value", valueCapture: "captured", valueLength: 11 });
    expect(input?.sequence).toBeGreaterThan(0);
  }, 15000);

  it("records sensitive input events without persisting their raw content", async () => {
    const result = await watchWebPage({
      url: `${url}?secret-input=1`,
      maxInteractions: 0,
      depth: 0,
      screenshots: false,
      headless: true,
      timeoutMs: 10000,
      durationMs: 2600,
      pollIntervalMs: 500
    });

    const input = Object.values(result.explorationGraph?.interactions ?? {}).find((item) => item.eventType === "input" && item.metadata?.target === "input#password");
    expect(input?.metadata?.input).toMatchObject({ valueCapture: "masked", valueLength: 12, fieldType: "password" });
    expect(input?.metadata?.input?.value).toBeUndefined();
    expect(input?.metadata?.input?.data).toBeUndefined();
    expect(input?.sequence).toBeGreaterThan(0);
  }, 15000);

  it("switches the watched state to a same-origin popup tab", async () => {
    const result = await watchWebPage({
      url: `${url}?popup=1`,
      maxInteractions: 0,
      depth: 0,
      screenshots: false,
      headless: true,
      timeoutMs: 10000,
      durationMs: 3000,
      pollIntervalMs: 500
    });

    expect(result.currentState.url).toBe(`${url}popup`);
    expect(result.currentState.elements.some((item) => item.text.includes("Same origin popup"))).toBe(true);
  }, 15000);

  it("records and ignores external popup tabs by default", async () => {
    const result = await watchWebPage({
      url: `${url}?external=1`,
      maxInteractions: 0,
      depth: 0,
      screenshots: false,
      headless: true,
      timeoutMs: 10000,
      durationMs: 3000,
      pollIntervalMs: 500,
      externalNavigationPolicy: "ignore"
    });

    expect(result.currentState.url).toBe(`${url}?external=1`);
    expect(result.stateChanges.some((change) => change.types.includes("external_navigation_detected"))).toBe(true);
    expect(result.stateChanges.some((change) => change.types.includes("external_navigation_ignored"))).toBe(true);
  }, 15000);

  it("returns to the observed page after same-tab external navigation with ignore policy", async () => {
    const observedUrl = `${url}?external-same-tab=1`;
    const result = await watchWebPage({
      url: observedUrl,
      maxInteractions: 0,
      depth: 0,
      screenshots: false,
      headless: true,
      timeoutMs: 10000,
      durationMs: 3500,
      pollIntervalMs: 500,
      externalNavigationPolicy: "ignore"
    });

    expect(result.currentState.url).toBe(observedUrl);
    expect(result.stateChanges.some((change) => change.types.includes("external_navigation_detected"))).toBe(true);
    expect(result.stateChanges.some((change) => change.types.includes("returned_to_observed_site"))).toBe(true);
  }, 15000);
});
