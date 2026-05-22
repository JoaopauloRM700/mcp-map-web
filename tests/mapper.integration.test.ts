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
              <div id="modal-root"></div>
              <script>
                document.getElementById('open-modal').addEventListener('click', () => {
                  document.getElementById('modal-root').innerHTML = '<div role="dialog" aria-modal="true"><button>Close</button><p>Saved successfully</p></div>';
                });
                document.getElementById('menu').addEventListener('click', event => {
                  event.currentTarget.setAttribute('aria-expanded', 'true');
                });
                ${shouldAutoUpdate ? "setTimeout(() => { document.getElementById('modal-root').innerHTML = '<div role=\"status\">Auto update saved successfully</div>'; }, 1200);" : ""}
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
    await expect(fs.readFile("artifacts/test-live-map.log", "utf8")).resolves.toContain("Initial mapping captured");
    const index = JSON.parse(await fs.readFile("artifacts/pages/index.json", "utf8")) as Record<string, unknown>;
    expect(index[`${url}?auto=1`]).toBeTruthy();
  });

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
