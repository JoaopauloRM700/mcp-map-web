import path from "node:path";
import { ExtensionObserverServer, type ExtensionObserverServerOptions } from "./observer/collector.js";

type CliOptions = ExtensionObserverServerOptions & { help?: boolean };

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const { help: _help, ...serverOptions } = options;
  const server = new ExtensionObserverServer({
    ...serverOptions,
    onUpdate: (update) => {
      console.log(`[${new Date().toISOString()}] ${update.logLine}`);
    },
    onLog: (entry) => {
      if (entry.level === "warn" || entry.level === "error") {
        console.log(`[${entry.timestamp}] ${entry.level.toUpperCase()} ${entry.message}`);
      }
    }
  });
  const info = await server.start();

  console.log(`Extension observer server: http://${info.host}:${info.port}`);
  console.log(`Live JSON: ${info.outputPath}`);
  console.log(`Live log: ${info.logPath}`);
  console.log(`Per-URL maps: ${info.pageMapDir}`);
  console.log(`Allowed origins: ${info.allowedOrigins.join(", ")}`);
  console.log("Build and load the extension from extension-dist/. Stop this server with Ctrl+C.");

  const stop = async () => {
    await server.stop();
    process.exit(0);
  };

  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {};

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    switch (arg) {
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
      case "--allowed-origin":
        options.allowedOrigins = [...(options.allowedOrigins ?? []), requireValue(arg, next)];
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
  npm run observer:server -- [options]

Options:
  --host                 Host to bind. Default: 127.0.0.1.
  --port                 Port to bind. Default: 4370.
  --output, -o           Live JSON output. Default: artifacts/extension-map.json.
  --log, --log-path      Text log path. Default: beside output.
  --page-map-dir         Per-URL map directory. Default: beside output under extension-pages/.
  --write-page-maps      true or false. Default: true.
  --allowed-origin       Allowed page origin. Repeatable. Default: *.
`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
