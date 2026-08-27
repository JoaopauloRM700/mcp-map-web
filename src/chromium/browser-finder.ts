import fs from "node:fs/promises";
import path from "node:path";

export async function findBrowserExecutable(explicitPath?: string): Promise<string> {
  if (explicitPath) {
    const resolved = path.resolve(explicitPath);
    if (await exists(resolved)) return resolved;
    throw new Error(`Browser executable not found: ${resolved}`);
  }

  const configuredPaths = await loadBrowserPathConfig();
  const candidates = [
    ...getBrowserCandidates(process.platform, process.env, configuredPaths),
    ...(await findPlaywrightChromiumCandidates())
  ];

  for (const candidate of candidates) {
    if (await exists(candidate)) return candidate;
  }

  throw new Error("Could not find Chrome, Edge, or Chromium. Pass --browser-path C:\\path\\to\\chrome.exe.");
}

export function getBrowserCandidates(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  configuredPaths: string[] = []
): string[] {
  const candidates = [env.CHROME_PATH, env.EDGE_PATH, ...configuredPaths];

  if (platform === "win32") {
    const join = path.win32.join;
    candidates.push(
      env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Chromium", "Application", "chrome.exe") : undefined,
      env.PROGRAMFILES ? join(env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe") : undefined,
      env["PROGRAMFILES(X86)"] ? join(env["PROGRAMFILES(X86)"]!, "Google", "Chrome", "Application", "chrome.exe") : undefined,
      env.PROGRAMFILES ? join(env.PROGRAMFILES, "Microsoft", "Edge", "Application", "msedge.exe") : undefined,
      env["PROGRAMFILES(X86)"] ? join(env["PROGRAMFILES(X86)"]!, "Microsoft", "Edge", "Application", "msedge.exe") : undefined
    );
  } else if (platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge",
      "/usr/bin/microsoft-edge-stable",
      "/snap/bin/chromium",
      "/opt/google/chrome/google-chrome",
      "/opt/microsoft/msedge/microsoft-edge"
    );
  }

  return [...new Set(candidates.filter((candidate): candidate is string => Boolean(candidate)))];
}

export function parseBrowserPathConfig(config: unknown): string[] {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("Browser path configuration must be a JSON object.");
  }

  const record = config as Record<string, unknown>;
  const paths = ["chrome", "edge", "chromium"].map((name) => {
    const value = record[name];
    if (value !== undefined && typeof value !== "string") {
      throw new Error(`Browser path configuration field \"${name}\" must be a string.`);
    }
    return value;
  });

  return [...new Set(paths.filter((browserPath): browserPath is string => Boolean(browserPath?.trim())))];
}

export async function loadBrowserPathConfig(
  configPath = process.env.BROWSER_PATHS_FILE ?? path.join(process.cwd(), "config", "browser-paths.json")
): Promise<string[]> {
  try {
    const contents = await fs.readFile(configPath, "utf8");
    return parseBrowserPathConfig(JSON.parse(contents));
  } catch (error) {
    if (isFileNotFoundError(error)) return [];
    if (error instanceof SyntaxError) {
      throw new Error(`Invalid browser path configuration JSON: ${path.resolve(configPath)}`);
    }
    throw error;
  }
}

async function findPlaywrightChromiumCandidates(): Promise<string[]> {
  const root = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "ms-playwright") : undefined;
  if (!root || !(await exists(root))) return [];

  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("chromium-"))
    .map((entry) => path.join(root, entry.name, "chrome-win", "chrome.exe"))
    .reverse();
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function isFileNotFoundError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}
