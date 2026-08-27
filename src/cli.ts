import fs from "node:fs/promises";
import path from "node:path";
import { mapWebPage, watchWebPage } from "./core/mapper.js";
import type { MapperOptions, WatchOptions } from "./core/types.js";

type CliOptions = Partial<WatchOptions> & { help?: boolean; watch?: boolean };

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args.url || args.help) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  if (args.watch) {
    const outputPath = args.outputPath ?? path.resolve("artifacts/live-map.json");
    const logPath = args.logPath ?? path.join(path.dirname(outputPath), `${path.basename(outputPath, path.extname(outputPath))}.log`);
    const pageMapDir = args.pageMapDir ?? path.join(path.dirname(outputPath), "pages");
    const introLines = [
      `Opening watched browser for ${args.url}`,
      `Live JSON will be updated at ${outputPath}`,
      `Live log will be updated at ${logPath}`,
      `Per-URL maps will be written under ${pageMapDir}`,
      `External navigation policy: ${args.externalNavigationPolicy ?? "ignore"}`,
      "Interact with the browser manually. Stop this process with Ctrl+C."
    ];
    for (const line of introLines) console.log(line);
    await appendCliLogLines(logPath, introLines);

    await watchWebPage({
      ...(args as WatchOptions),
      outputPath,
      logPath,
      pageMapDir,
      headless: args.headless ?? false,
      maxInteractions: args.maxInteractions ?? 0,
      onUpdate: (update) => {
        console.log(update.logLine);
      }
    });
    return;
  }

  const result = await mapWebPage(args as MapperOptions);
  const json = JSON.stringify(result, null, 2);

  if (args.outputPath) {
    await fs.mkdir(path.dirname(args.outputPath), { recursive: true });
    await fs.writeFile(args.outputPath, json, "utf8");
    console.log(`Mapping written to ${args.outputPath}`);
  } else {
    console.log(json);
  }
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
      case "--max-interactions":
        options.maxInteractions = Number(requireValue(arg, next));
        index += 1;
        break;
      case "--depth":
        options.depth = Number(requireValue(arg, next));
        index += 1;
        break;
      case "--screenshots":
        options.screenshots = parseBoolean(requireValue(arg, next));
        index += 1;
        break;
      case "--capture-input-values":
        options.captureInputValues = parseBoolean(requireValue(arg, next));
        index += 1;
        break;
      case "--headless":
        options.headless = parseBoolean(requireValue(arg, next));
        index += 1;
        break;
      case "--timeout-ms":
        options.timeoutMs = Number(requireValue(arg, next));
        index += 1;
        break;
      case "--output":
      case "-o":
        options.outputPath = path.resolve(requireValue(arg, next));
        index += 1;
        break;
      case "--watch":
        options.watch = next && !next.startsWith("--") ? parseBoolean(next) : true;
        if (next && !next.startsWith("--")) index += 1;
        break;
      case "--duration-ms":
        options.durationMs = Number(requireValue(arg, next));
        index += 1;
        break;
      case "--poll-interval-ms":
        options.pollIntervalMs = Number(requireValue(arg, next));
        index += 1;
        break;
      case "--external-navigation-policy":
        options.externalNavigationPolicy = parseExternalNavigationPolicy(requireValue(arg, next));
        index += 1;
        break;
      case "--log":
      case "--log-path":
        options.logPath = path.resolve(requireValue(arg, next));
        index += 1;
        break;
      case "--page-map-dir":
        options.pageMapDir = path.resolve(requireValue(arg, next));
        index += 1;
        break;
      case "--write-page-maps":
        options.writePageMaps = parseBoolean(requireValue(arg, next));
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

function parseBoolean(value: string): boolean {
  if (["true", "1", "yes", "y"].includes(value.toLowerCase())) return true;
  if (["false", "0", "no", "n"].includes(value.toLowerCase())) return false;
  throw new Error(`Invalid boolean value: ${value}`);
}

function printHelp(): void {
  console.log(`Usage:
  npm run map -- --url https://example.com [options]

Options:
  --url, -u              URL to map. Required.
  --max-interactions    Maximum safe clicks. Default: 8.
  --depth               Exploration depth. Default: 1.
  --screenshots         true or false. Default: false.
  --capture-input-values
                        true or false. Captures non-sensitive text input. Default: true.
  --headless            true or false. Default: true.
  --timeout-ms          Navigation timeout. Default: 30000.
  --output, -o          Optional JSON output path.
  --watch               Keep a visible browser open and update JSON while you interact.
  --duration-ms         Watch duration. Default: 0, meaning until Ctrl+C or browser close.
  --poll-interval-ms    Watch polling interval. Default: 1000.
  --external-navigation-policy
                        ignore, follow, or stop. Default: ignore.
  --log, --log-path     Watch log path. Default: beside output, e.g. artifacts/map.log.
  --page-map-dir        Directory for per-URL maps. Default: beside output under pages/.
  --write-page-maps     true or false. Default: true.
`);
}

function parseExternalNavigationPolicy(value: string): "ignore" | "follow" | "stop" {
  if (value === "ignore" || value === "follow" || value === "stop") return value;
  throw new Error(`Invalid external navigation policy: ${value}`);
}

async function appendCliLogLines(logPath: string, lines: string[]): Promise<void> {
  await fs.mkdir(path.dirname(logPath), { recursive: true });
  const timestamp = new Date().toISOString();
  await fs.appendFile(logPath, lines.map((line) => `[${timestamp}] ${line}`).join("\n") + "\n", "utf8");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
