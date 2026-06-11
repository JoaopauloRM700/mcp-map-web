import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { findBrowserExecutable } from "./chromium/browser-finder.js";

interface CliOptions {
  url?: string;
  browserPath?: string;
  profileDir?: string;
  remoteDebuggingPort?: number;
  help?: boolean;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || !options.url) {
    printHelp();
    process.exit(options.help ? 0 : 1);
  }

  const browserPath = await findBrowserExecutable(options.browserPath);
  const profileDir = path.resolve(options.profileDir ?? path.join("artifacts", "observer-browser-profile"));
  const remoteDebuggingPort = options.remoteDebuggingPort ?? 9222;
  await fs.mkdir(profileDir, { recursive: true });

  const args = [
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${remoteDebuggingPort}`,
    "--remote-allow-origins=*",
    "--no-first-run",
    "--new-window",
    options.url
  ];

  const child = spawn(browserPath, args, {
    detached: true,
    stdio: "ignore"
  });
  child.unref();

  console.log(`Opened browser: ${browserPath}`);
  console.log(`Profile: ${profileDir}`);
  console.log(`CDP endpoint: http://127.0.0.1:${remoteDebuggingPort}`);
  console.log(`URL: ${options.url}`);
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {};

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    switch (arg) {
      case "--url":
      case "-u":
        options.url = requireValue(arg, next);
        index += 1;
        break;
      case "--browser-path":
        options.browserPath = requireValue(arg, next);
        index += 1;
        break;
      case "--profile-dir":
        options.profileDir = requireValue(arg, next);
        index += 1;
        break;
      case "--remote-debugging-port":
      case "--port":
        options.remoteDebuggingPort = Number(requireValue(arg, next));
        index += 1;
        break;
      case "--help":
      case "-h":
        options.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function requireValue(name: string, value?: string): string {
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${name}`);
  }
  return value;
}

function printHelp(): void {
  console.log(`Usage:
  npm run observer:chromium -- --url https://projects.ultimateqa.com/

Options:
  --url, -u          URL to open. Required.
  --browser-path     Optional path to chrome.exe, msedge.exe, or chromium.
  --profile-dir      Isolated browser profile. Default: artifacts/observer-browser-profile.
  --port             Remote debugging port. Default: 9222.
`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
