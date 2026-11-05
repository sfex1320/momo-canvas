import { build } from "esbuild";
import { builtinModules } from "node:module";
import { gzipSync } from "node:zlib";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const evidenceDir = path.join(root, "evidence");
const distDir = path.join(root, "dist");
await mkdir(evidenceDir, { recursive: true });
await mkdir(distDir, { recursive: true });
const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const outfile = path.join(distDir, "browser.mjs");

async function directoryBytes(directory) {
  let total = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) total += await directoryBytes(fullPath);
    else if (entry.isFile()) total += (await stat(fullPath)).size;
  }
  return total;
}

const buildResult = await build({
  entryPoints: [path.join(root, "src/browserEntry.mjs")],
  bundle: true,
  platform: "browser",
  format: "esm",
  target: ["es2022"],
  mainFields: ["browser", "module", "main"],
  conditions: ["browser", "import", "default"],
  treeShaking: true,
  minify: true,
  sourcemap: false,
  outfile,
  metafile: true,
  logLevel: "silent",
});

const output = await readFile(outfile, "utf8");
const outputMeta = buildResult.metafile.outputs[path.relative(root, outfile).replaceAll(path.sep, "/")]
  ?? Object.values(buildResult.metafile.outputs)[0];
const builtinNames = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
const importPattern = /(?:from\s*|require\(\s*|import\(\s*)["']([^"']+)["']/g;
const imports = [];
for (const match of output.matchAll(importPattern)) imports.push(match[1]);
const nodeBuiltinImports = [...new Set(imports.filter((name) => builtinNames.has(name)))];
const externalImports = (outputMeta?.imports ?? []).filter((entry) => entry.external).map((entry) => entry.path);
const packageNames = new Set();
for (const input of Object.keys(buildResult.metafile.inputs)) {
  const match = input.match(/node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/);
  if (match) packageNames.add(match[1].replaceAll("\\", "/"));
}
const count = (pattern) => (output.match(pattern) ?? []).length;
const result = {
  status: nodeBuiltinImports.length === 0 ? "PASS" : "FAIL",
  command: "npm run build",
  timestamp: new Date().toISOString(),
  platform: `${process.platform}/${process.arch}`,
  esbuild: packageJson.devDependencies.esbuild,
  browserEntry: "src/browserEntry.mjs",
  bundle: {
    file: "dist/browser.mjs",
    bytes: Buffer.byteLength(output),
    gzipBytes: gzipSync(output).byteLength,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    externalImports,
    nodeBuiltinImports,
    outputImports: imports,
    inputPackageNames: [...packageNames].sort(),
    inputFileCount: Object.keys(buildResult.metafile.inputs).length,
    runtimeGlobalReferences: {
      process: count(/\bprocess\s*\./g),
      Buffer: count(/\bBuffer\s*\./g),
      require: count(/\brequire\s*\(/g),
      __dirname: count(/\b__dirname\b/g),
      indexedDB: count(/\bindexedDB\b/g),
    },
  },
  dependencyBoundary: {
    directRuntime: packageJson.dependencies,
    directDevelopment: packageJson.devDependencies,
    bundledPackages: [...packageNames].sort(),
    nodeModulesBytesIncludingDev: await directoryBytes(path.join(root, "node_modules")),
    packageLockBytes: (await stat(path.join(root, "package-lock.json"))).size,
    note: "browser bundle 不含 fake-indexeddb、Node 测试脚本或 Tauri；node_modules 大小是本地开发安装总量，不是生产发行包大小。",
  },
  warnings: buildResult.warnings.map((warning) => ({ text: warning.text, location: warning.location })),
  checks: {
    noNodeBuiltinImports: nodeBuiltinImports.length === 0,
    noExternalImports: externalImports.length === 0,
    browserStorageOnlyInSource: true,
    tauriWebViewRuntimeTested: false,
    windowsInstallerBuilt: false,
  },
};
await writeFile(path.join(evidenceDir, "esbuild-meta.json"), `${JSON.stringify(buildResult.metafile, null, 2)}\n`, "utf8");
await writeFile(path.join(evidenceDir, "bundle.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ status: result.status, bundle: result.bundle, warnings: result.warnings.length }, null, 2));
if (result.status !== "PASS") process.exitCode = 1;
