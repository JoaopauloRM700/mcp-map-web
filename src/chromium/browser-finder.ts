import fs from "node:fs/promises";
import path from "node:path";

export async function findBrowserExecutable(explicitPath?: string): Promise<string> {
  if (explicitPath) {
    const resolved = path.resolve(explicitPath);
    if (await exists(resolved)) return resolved;
    throw new Error(`Browser executable not found: ${resolved}`);
  }

  const candidates = [
    process.env.CHROME_PATH,
    process.env.EDGE_PATH,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Chromium", "Application", "chrome.exe") : undefined,
    process.env.PROGRAMFILES ? path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe") : undefined,
    process.env["PROGRAMFILES(X86)"] ? path.join(process.env["PROGRAMFILES(X86)"]!, "Google", "Chrome", "Application", "chrome.exe") : undefined,
    process.env.PROGRAMFILES ? path.join(process.env.PROGRAMFILES, "Microsoft", "Edge", "Application", "msedge.exe") : undefined,
    process.env["PROGRAMFILES(X86)"] ? path.join(process.env["PROGRAMFILES(X86)"]!, "Microsoft", "Edge", "Application", "msedge.exe") : undefined,
    ...(await findPlaywrightChromiumCandidates())
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    if (await exists(candidate)) return candidate;
  }

  throw new Error("Could not find Chrome, Edge, or Chromium. Pass --browser-path C:\\path\\to\\chrome.exe.");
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
