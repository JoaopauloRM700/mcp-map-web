import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { watchChromiumCdp } from "../src/observer/cdp-watcher.js";

const shouldRun = process.env.RUN_BROWSER_TESTS === "1";

describe.skipIf(!shouldRun)("CDP watcher browser integration", () => {
  let server: http.Server;
  let url: string;

  beforeAll(async () => {
    server = http.createServer((_, response) => {
      response.setHeader("content-type", "text/html");
      response.end(`<!doctype html>
        <html><body>
          <input id="name" aria-label="Name" />
          <input id="secret" type="password" aria-label="Secret" />
          <button id="action">Action</button>
          <div id="status"></div>
          <script>document.getElementById('action').addEventListener('click', () => { document.getElementById('status').textContent = 'Clicked'; });</script>
        </body></html>`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Could not start CDP fixture server");
    url = `http://127.0.0.1:${address.port}/`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  it("captures input and click metadata while masking sensitive content", async () => {
    const browser = await chromium.launch({
      headless: true,
      args: ["--remote-debugging-port=9223", "--remote-allow-origins=*"]
    });
    try {
      const page = await browser.newPage();
      await page.goto(url);
      const watch = watchChromiumCdp({
        host: "127.0.0.1",
        port: 9223,
        url,
        durationMs: 2200,
        pollIntervalMs: 250,
        writePageMaps: false,
        outputPath: "artifacts/cdp-integration-map.json"
      });

      await page.waitForTimeout(450);
      await page.locator("#name").fill("Maria");
      await page.locator("#secret").fill("super-secret");
      await page.locator("#action").click({ position: { x: 10, y: 10 } });
      const result = await watch;
      const interactions = Object.values(result.explorationGraph?.interactions ?? {});

      const plainInput = interactions.find((item) => item.eventType === "input" && item.metadata?.target === "input#name");
      expect(plainInput?.metadata?.input).toMatchObject({ value: "Maria", valueCapture: "captured", valueLength: 5 });

      const sensitiveInput = interactions.find((item) => item.eventType === "input" && item.metadata?.target === "input#secret");
      expect(sensitiveInput?.metadata?.input).toMatchObject({ valueCapture: "masked", valueLength: 12 });
      expect(sensitiveInput?.metadata?.input?.value).toBeUndefined();
      expect(sensitiveInput?.metadata?.input?.data).toBeUndefined();

      const click = interactions.find((item) => item.eventType === "click" && item.metadata?.target === "button#action");
      expect(click?.metadata?.click).toMatchObject({ button: "left", targetArea: expect.any(Object), coordinates: expect.any(Object) });
      expect(click?.sequence).toBeGreaterThan(0);
    } finally {
      await browser.close();
    }
  }, 15000);
});
