import { describe, expect, it } from "vitest";
import { getBrowserCandidates, parseBrowserPathConfig } from "../src/chromium/browser-finder.js";

describe("browser executable discovery", () => {
  it("includes Linux browser locations", () => {
    const candidates = getBrowserCandidates("linux", {});

    expect(candidates).toContain("/usr/bin/google-chrome");
    expect(candidates).toContain("/usr/bin/chromium");
    expect(candidates).toContain("/usr/bin/microsoft-edge");
  });

  it("keeps explicit environment paths ahead of defaults", () => {
    const candidates = getBrowserCandidates("linux", {
      CHROME_PATH: "/custom/chrome"
    });

    expect(candidates[0]).toBe("/custom/chrome");
  });

  it("adds paths from the browser configuration document before system defaults", () => {
    const configuredPaths = parseBrowserPathConfig({
      chrome: "/custom/chrome",
      edge: "/custom/edge",
      chromium: "/custom/chromium"
    });
    const candidates = getBrowserCandidates("linux", {}, configuredPaths);

    expect(candidates.slice(0, 3)).toEqual([
      "/custom/chrome",
      "/custom/edge",
      "/custom/chromium"
    ]);
  });

  it("includes Windows and macOS locations", () => {
    const windows = getBrowserCandidates("win32", {
      LOCALAPPDATA: "C:\\Users\\tester\\AppData\\Local",
      PROGRAMFILES: "C:\\Program Files"
    });
    const macos = getBrowserCandidates("darwin", {});

    expect(windows).toContain("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
    expect(macos).toContain("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
  });
});
