import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, posix, resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const readConfig = async name => JSON.parse(await readFile(new URL("../config/" + name, import.meta.url), "utf8"));
const defaults = await readConfig("mirrors.default.json");
const { schemaVersion, components } = await readConfig("runtime-components.json");
const budget = defaults.nasMirror.storageBudgetGb * 1_000_000_000;
const { connectTimeoutSec, readTimeoutSec, maxRetriesPerMirror } = defaults.downloadPolicy;
const root = fileURLToPath(new URL("../", import.meta.url));
const nas = "sfex1320@192.168.2.30";
const nasDir = "/volume1/docker/momo-canvas/mirrors";

const { values } = parseArgs({ options: {
  out: { type: "string", default: "work/nas-mirrors-staging" },
  "dry-run": { type: "boolean" },
  push: { type: "boolean" },
} });
const out = resolve(root, values.out);

function validateCatalog() {
  const ids = new Set();
  const paths = new Set();
  let reserved = 0;
  for (const row of components) {
    const limit = row.size ?? row.maxSize;
    if (!row.id || ids.has(row.id) || !row.name || !row.description
      || !/^(?:[\w-]+\/)+[\w.-]+$/.test(row.relativePath) || /\/\.{1,2}$/.test(row.relativePath)
      || paths.has(row.relativePath) || !Object.hasOwn(defaults.groups, row.sourceKind)
      || !Number.isSafeInteger(limit) || limit <= 0
      || !/^(?:[a-f0-9]{64}|admin-prewarm)$/.test(row.sha256)) {
      throw new Error(`组件清单无效（${row.id}）`);
    }
    for (const value of [row.officialUrl, ...(row.domesticUrls ?? [])]) {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error(`镜像地址无效（${row.id}）`);
    }
    ids.add(row.id);
    paths.add(row.relativePath);
    reserved += limit;
  }
  if (reserved >= budget) throw new Error("组件预算必须小于 NAS 镜像容量上限。");
  return reserved;
}

// 预热只从上游取件。NAS 路径由本次发布生成，避免读取自己的旧缓存。
function candidates(row) {
  const sources = defaults.groups[row.sourceKind].filter(source => source.region === "cn")
    .sort((a, b) => a.priority - b.priority);
  const urls = row.domesticUrls ?? sources.flatMap(source => source.prefix ? [source.prefix + row.officialUrl] : []);
  return [...new Set([...urls, row.officialUrl])];
}

async function measure(row, stream, destination, controller, resetTimeout) {
  const hash = createHash("sha256");
  let size = 0;
  const meter = new Transform({
    transform(chunk, _encoding, done) {
      resetTimeout?.();
      size += chunk.length;
      if (size > (row.size ?? row.maxSize)) return done(new Error("文件超过组件体积上限"));
      hash.update(chunk);
      done(null, destination ? chunk : undefined);
    },
  });
  if (destination) {
    await pipeline(stream, meter, createWriteStream(destination, { flags: "wx" }), { signal: controller?.signal });
  } else {
    await pipeline(stream, meter, async source => { for await (const _chunk of source) { /* 只计算摘要 */ } },
      { signal: controller?.signal });
  }
  if (!size || (row.size && size !== row.size)) throw new Error("文件大小与清单不符");
  return { size, sha256: hash.digest("hex") };
}

async function download(row, url, destination) {
  const controller = new AbortController();
  let timer;
  function resetTimeout(seconds = readTimeoutSec) {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), seconds * 1000);
  }
  resetTimeout(connectTimeoutSec);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok || !response.body || /text\/html/.test(response.headers.get("content-type") ?? "")
      || new URL(response.url).protocol !== "https:") {
      throw new Error(`未取得有效下载文件（HTTP ${response.status}）`);
    }
    resetTimeout();
    return await measure(row, Readable.fromWeb(response.body), destination, controller, resetTimeout);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function stage(row) {
  const path = resolve(out, row.relativePath);
  const partial = path + `.${process.pid}.part`;
  await mkdir(dirname(path), { recursive: true });
  // 未发布摘要的条目，必须以官方 HTTPS 文件为基准后再接受镜像内容。
  const expected = row.sha256 === "admin-prewarm"
    ? (await download(row, row.officialUrl)).sha256 : row.sha256;
  const existing = await measure(row, createReadStream(path)).catch(() => undefined);
  if (existing?.sha256 === expected) return existing;
  for (const url of candidates(row)) {
    for (let attempt = 0; attempt <= maxRetriesPerMirror; attempt++) {
      try {
        const file = await download(row, url, partial);
        if (file.sha256 !== expected) throw new Error("SHA-256 校验失败");
        await rename(partial, path);
        return file;
      } catch (error) {
        console.error(`${row.name} · ${new URL(url).hostname} · ${error.message}`);
      } finally {
        await rm(partial, { force: true });
      }
    }
  }
  throw new Error(`所有镜像均未能提供通过校验的组件（${row.id}）`);
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: out, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} 同步失败，请检查 NAS 连接及目录权限。`);
}

async function main() {
  const reserved = validateCatalog();
  console.log(`体积预算 ${reserved} / ${budget} 字节（未知大小按上限计）`);
  if (values["dry-run"]) {
    for (const row of components) {
      console.log(`${row.name} · ${row.size ?? row.maxSize} 字节 · ${defaults.nasMirror.baseUrlPath}/${row.relativePath}`);
      for (const url of candidates(row)) console.log(`  ${url}`);
    }
    if (values.push) console.log(`同步目标 ${nas}:${nasDir}/`);
    return;
  }
  const files = [];
  for (const row of components) {
    const checked = await stage(row);
    files.push({ path: row.relativePath, ...checked });
    console.log(`已校验 ${row.relativePath} · ${checked.size} 字节`);
  }
  const manifest = resolve(out, "manifest.json");
  const temporary = manifest + `.${process.pid}.part`;
  try {
    await writeFile(temporary, JSON.stringify({ schemaVersion, files }, null, 2) + "\n", { flag: "wx" });
    await rename(temporary, manifest);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`已生成 ${manifest}`);
  if (!values.push) return;
  const directories = Map.groupBy(files, file => posix.dirname(file.path));
  run("ssh", [nas, "mkdir", "-p", ...[...directories.keys()].map(dir => `${nasDir}/${dir}`)]);
  for (const [dir, entries] of directories) {
    run("scp", ["-O", ...entries.map(file => file.path), `${nas}:${nasDir}/${dir}/`]);
  }
  run("scp", ["-O", "manifest.json", `${nas}:${nasDir}/`]);
}

await main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
