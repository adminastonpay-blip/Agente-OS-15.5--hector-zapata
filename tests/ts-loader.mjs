import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

// Load TypeScript through Node's CommonJS resolver so its compiler API enums
// are available consistently inside Node's ESM loader hooks.
const require = createRequire(import.meta.url);
const ts = require("typescript");

export async function resolve(specifier, context, nextResolve) {
  // Cloudflare runtime modules use non-Node URL schemes. Map the module
  // needed by the Worker entrypoint to an explicit test-only shim; never pass
  // cloudflare: URLs to Node's default ESM loader.
  if (specifier === "cloudflare:workers") {
    const shim = path.resolve(process.cwd(), "tests/cloudflare-workers-test-shim.mjs");
    return { url: pathToFileURL(shim).href, shortCircuit: true };
  }

  if (specifier.startsWith(".")) {
    const parent = context.parentURL ? fileURLToPath(context.parentURL) : process.cwd();
    const extension = path.extname(specifier);
    // TypeScript source uses NodeNext-style `.js` specifiers so the same import
    // works after compilation. During tests, resolve that specifier to its
    // sibling `.ts` source before delegating to Node's native resolver.
    const sourceSpecifier = extension === ".js"
      ? `${specifier.slice(0, -3)}.ts`
      : !extension
        ? `${specifier}.ts`
        : null;
    if (sourceSpecifier) {
      const candidate = path.resolve(path.dirname(parent), sourceSpecifier);
      if (existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".ts")) {
    const source = await readFile(fileURLToPath(url), "utf8");
    const transformed = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        useDefineForClassFields: false,
      },
      fileName: fileURLToPath(url),
    });
    return { format: "module", source: transformed.outputText, shortCircuit: true };
  }
  return nextLoad(url, context);
}
