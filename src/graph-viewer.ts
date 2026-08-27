import path from "node:path";
import { createGraphViewerServer } from "./visualizer/server.js";

interface CliOptions {
  inputPath?: string;
  host?: string;
  port?: number;
  help?: boolean;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  if (!options.inputPath) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const server = createGraphViewerServer({
    inputPath: options.inputPath,
    host: options.host,
    port: options.port
  });
  const info = await server.start();
  console.log(`Graph viewer: ${info.url}`);
  console.log(`Input JSON: ${path.resolve(options.inputPath)}`);
  console.log("Press Ctrl+C to stop.");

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
      case "--input":
      case "-i":
        options.inputPath = path.resolve(requireValue(arg, next));
        index += 1;
        break;
      case "--host":
        options.host = requireValue(arg, next);
        index += 1;
        break;
      case "--port":
        options.port = Number(requireValue(arg, next));
        if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
          throw new Error("Port must be an integer between 0 and 65535");
        }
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
  if (!value || value.startsWith("--")) throw new Error(`Missing value for ${name}`);
  return value;
}

function printHelp(): void {
  console.log(`Usage:
  npm run graph:view -- --input artifacts/live-map.json [options]

Options:
  --input, -i           JSON do mapeamento ou ExplorationGraph. Obrigatorio.
  --host                Host local. Default: 127.0.0.1.
  --port                Porta HTTP. Default: 4173; use 0 para porta livre.
  --help, -h            Mostrar esta ajuda.
`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
