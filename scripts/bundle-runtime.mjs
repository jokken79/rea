import { parse } from "@babel/parser";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// These packages account for many small file reads on JSON analysis paths.
// Keep Node builtins, native modules and asset/worker loaders external.
const sharedDependencies = new Set([
  "@bufbuild/protobuf",
  "@xmldom/xmldom",
  "plist",
  "saxes",
  "xmlbuilder",
  "xmlchars",
  "semver",
  "stream-json",
  "stream-chain",
  "lossless-json",
  "diff",
]);

const mcpDependencies = new Set([
  "@msgpack/msgpack",
  "entities",
  "parse5",
  "smol-toml",
  "yaml",
]);

/**
 * Reduce filesystem resolution during CLI and MCP startup. Keep worker
 * entrypoints and MCP dependencies separate from the CLI bundle. Dynamic imports can split
 * into lazy chunks unless the same module is also statically reachable.
 */
export const bundleRuntime = async (root) => {
  const compiledRoot = resolve(root, "dist");
  // CLI, MCP, workers and updater fixtures share one release-identity owner.
  // The recorded CLI command registrars stay one replaceable build fact too.
  const recordedModules = new Set(
    ["generatedPackageMetadata.js", "recordedCliCommandRegistrations.js"].map(
      (name) => join(compiledRoot, name),
    ),
  );
  const isMetadataModule = (id) =>
    isAbsolute(id) && recordedModules.has(resolve(id));
  const { rolldown, RUNTIME_MODULE_ID } = await import("rolldown");
  const { imports = {} } = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );
  for (const [directory, entries] of [
    ["mcp", { main: "main.js" }],
    [
      "cli-runtime",
      {
        cli: "cli.js",
        cliOneShot: "cliOneShot.js",
        cliBuiltinArguments: "cliBuiltinArguments.js",
        cliResultOutput: "cli/cliResultOutput.js",
        mcpDoctor: "mcpDoctor.js",
      },
    ],
  ]) {
    const bundle = await rolldown({
      input: Object.fromEntries(
        Object.entries(entries).map(([name, path]) => [
          name,
          join(compiledRoot, path),
        ]),
      ),
      platform: "node",
      // Drop unused exports but retain side effects and module initialization order.
      treeshake: directory === "mcp",
      external: (source) => {
        if (isMetadataModule(source)) return true;
        if (source.startsWith(".") || isAbsolute(source)) return false;
        // Leave UMD loaders such as jsonc-parser external: their local
        // require calls must resolve beside the original package.
        // Keep MCP on the SDK's external Zod instance.
        const parts = source.split("/");
        const name = source.startsWith("@")
          ? parts.slice(0, 2).join("/")
          : parts[0];
        if (directory === "cli-runtime" && name === "zod") return false;
        if (directory === "mcp" && mcpDependencies.has(name)) return false;
        return !sharedDependencies.has(name);
      },
      plugins: [
        {
          name: "preserve-compiled-module-locations",
          transform(code, id) {
            if (id === RUNTIME_MODULE_ID) return null;
            if (!code.includes("import.meta")) return null;
            const sourcePath = relative(compiledRoot, id);
            if (
              isAbsolute(sourcePath) ||
              sourcePath === ".." ||
              sourcePath.startsWith(`..${sep}`)
            )
              throw new Error(`Runtime bundle input is outside dist: ${id}`);
            // Each output directory is directly under dist. Preserve the original
            // module URL, including URL escaping, for bridges and createRequire.
            const moduleUrl = `new URL(${JSON.stringify(`../${sourcePath.split(sep).map(encodeURIComponent).join("/")}`)}, import.meta.url).href`;
            const edits = [];
            const visit = (node) => {
              if (node === null || typeof node !== "object") return;
              const isMeta = (value) =>
                value?.type === "MetaProperty" &&
                value.meta.name === "import" &&
                value.property.name === "meta";
              if (
                node.type === "CallExpression" &&
                node.callee.type === "MemberExpression" &&
                !node.callee.computed &&
                isMeta(node.callee.object) &&
                node.callee.property.name === "resolve" &&
                node.arguments.length === 1 &&
                node.arguments[0].type === "StringLiteral" &&
                Object.hasOwn(imports, node.arguments[0].value)
              )
                // Package imports resolve in the same package scope after bundling.
                return;
              if (
                node.type === "MemberExpression" &&
                !node.computed &&
                isMeta(node.object) &&
                node.property.name === "url"
              ) {
                edits.push({ start: node.start, end: node.end });
                return;
              }
              if (isMeta(node))
                throw new Error(
                  `Unsupported import.meta use in runtime bundle: ${id}`,
                );
              for (const value of Object.values(node)) {
                if (Array.isArray(value)) value.forEach(visit);
                else visit(value);
              }
            };
            visit(parse(code, { sourceType: "module" }).program);
            for (const { start, end } of edits.sort(
              (a, b) => b.start - a.start,
            ))
              code = code.slice(0, start) + moduleUrl + code.slice(end);
            return { code, map: null };
          },
        },
      ],
    });
    try {
      await bundle.write({
        dir: join(compiledRoot, directory),
        format: "esm",
        entryFileNames: "[name].js",
        chunkFileNames:
          directory === "mcp"
            ? "[name]-[hash].js"
            : (chunk) => {
                // Keep lazy facades distinguishable when source basenames repeat.
                if (typeof chunk.facadeModuleId !== "string")
                  return "[name]-[hash].js";
                const path = relative(compiledRoot, chunk.facadeModuleId);
                return `${path.replace(/\.js$/u, "").split(sep).join("__")}-[hash].js`;
              },
        paths: (id) => {
          if (id === "@zip.js/zip.js") return "./zip.cjs";
          return isMetadataModule(id) ? "../" + relative(compiledRoot, id) : id;
        },
        minifyInternalExports: directory === "mcp",
        codeSplitting: true,
        strictExecutionOrder: true,
        minify: false,
        sourcemap: false,
      });
      // zip.js ships the same API as a standalone CommonJS bundle. Route
      // each runtime through one instance, including its worker setup.
      // Resolve the package at runtime so relocation and package exports work.
      await writeFile(
        join(compiledRoot, directory, "zip.cjs"),
        'module.exports = require("@zip.js/zip.js");\n',
      );
    } finally {
      await bundle.close();
    }
  }
};

if (
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
)
  await bundleRuntime(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
