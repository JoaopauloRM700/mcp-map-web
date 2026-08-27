import path from "node:path";
import { watchChromiumCdp, type CdpWatchOptions } from "./observer/cdp-watcher.js";

type CliOptions = CdpWatchOptions & { help?: boolean };

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const outputPath = options.outputPath ?? path.resolve("artifacts/cdp-map.json");
  const logPath = options.logPath ?? path.join(path.dirname(outputPath), `${path.basename(outputPath, path.extname(outputPath))}.log`);
  const pageMapDir = options.pageMapDir ?? path.join(path.dirname(outputPath), "cdp-pages");

  console.log(`Connecting to Chromium CDP at http://${options.host ?? "127.0.0.1"}:${options.port ?? 9222}`);
  console.log(`Live JSON will be updated at ${outputPath}`);
  console.log(`Live log will be updated at ${logPath}`);
  console.log(`Per-URL maps will be written under ${pageMapDir}`);
  console.log(`Polling interval: ${options.pollIntervalMs ?? 500}ms`);
  console.log("Interact with the Chromium window manually. Stop this process with Ctrl+C.");

  await watchChromiumCdp({
    ...options,
    outputPath,
    logPath,
    pageMapDir,
    onUpdate: (update) => {
      console.log(update.logLine);
    }
  });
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
      case "--host":
        options.host = requireValue(arg, next);
        index += 1;
        break;
      case "--port":
        options.port = Number(requireValue(arg, next));
        index += 1;
        break;
      case "--output":
      case "-o":
        options.outputPath = path.resolve(requireValue(arg, next));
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
      case "--capture-input-values":
        options.captureInputValues = parseBoolean(requireValue(arg, next));
        index += 1;
        break;
      case "--poll-interval-ms":
        options.pollIntervalMs = Number(requireValue(arg, next));
        index += 1;
        break;
      case "--duration-ms":
        options.durationMs = Number(requireValue(arg, next));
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
  npm run observer:watch -- --url https://example.com --output artifacts/cdp-map.json

Options:
  --url, -u              Optional URL/origin used to select the Chromium tab.
  --host                 CDP host. Default: 127.0.0.1.
  --port                 CDP port. Default: 9222.
  --output, -o           Live JSON output. Default: artifacts/cdp-map.json.
  --log, --log-path      Text log path. Default: beside output.
  --page-map-dir         Per-URL map directory. Default: beside output under cdp-pages/.
  --write-page-maps      true or false. Default: true.
  --capture-input-values true or false. Captures non-sensitive text input. Default: true.
  --poll-interval-ms     Snapshot interval. Default: 500.
  --duration-ms          Watch duration. Default: 0, meaning until Ctrl+C.
`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
