import fs from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

const SOURCE_DIR = path.resolve("src", "extension");
const OUTPUT_DIR = path.resolve("extension-dist");
const SCRIPT_FILES = ["background", "content-script", "page-bridge", "popup"];

async function main(): Promise<void> {
  await fs.rm(OUTPUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUTPUT_DIR, { recursive: true });

  await copy("manifest.json");
  await copy("popup.html");

  for (const name of SCRIPT_FILES) {
    const input = path.join(SOURCE_DIR, `${name}.ts`);
    const output = path.join(OUTPUT_DIR, `${name}.js`);
    const source = await fs.readFile(input, "utf8");
    const transpiled = ts.transpileModule(source, {
      fileName: input,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.None,
        lib: ["ES2022", "DOM"],
        strict: true,
        removeComments: false
      }
    });
    await fs.writeFile(output, transpiled.outputText, "utf8");
  }

  console.log(`Extension written to ${OUTPUT_DIR}`);
  console.log("Load this directory in Chrome/Edge as an unpacked extension.");
}

async function copy(filename: string): Promise<void> {
  await fs.copyFile(path.join(SOURCE_DIR, filename), path.join(OUTPUT_DIR, filename));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
