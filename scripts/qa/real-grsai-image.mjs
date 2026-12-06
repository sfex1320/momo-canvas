import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../package.json', import.meta.url));
const submitPath = '/v1/api/generate';
const maxPreviewEdge = 1600;
const defaultPrompt = 'A wide mountain valley at sunrise, with layered forested ridges, fine detail in moss and stones, and clear reflections in a still lake. Natural colors. No people, lettering, or signage.';
const dryKey = 'grsai-dry-run-placeholder';
const safeHeaders = new Set(['accept', 'cache-control', 'content-length', 'content-type', 'user-agent']);
const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp' };

class CheckError extends Error {}
const reject = message => { throw new CheckError(message); };
const omitFromBody = key => /auth|token|secret|password|credential|api.?key|cookie|signature|^key$|^sig$/i.test(key);
const isReference = key => /^(?:refs?|reference(?:images?|imageurls?|urls?)?|ref(?:images?|imageurls?|urls?)|images?|imageurls?|image(?:[0-9]+|input|list|base64)|input(?:image(?:s|urls?)?|images?|urls?)|mask(?:image|url)?|initimages?|source(?:image(?:s|urls?)?|url)|initimageurl)$/.test(key.toLowerCase().replace(/[^a-z0-9]/g, ''));

function credentialGuard() {
  const variants = new Set();
  const add = value => {
    if (typeof value !== 'string' || !value) return;
    const uri = encodeURIComponent(value);
    const form = new URLSearchParams({ value }).toString().slice(6);
    const base64 = Buffer.from(value).toString('base64');
    for (const variant of [value, JSON.stringify(value).slice(1, -1), uri, form, uri.replace(/%[\dA-F]{2}/g, char => char.toLowerCase()), form.replace(/%[\dA-F]{2}/g, char => char.toLowerCase()), base64, base64.replace(/=+$/, ''), Buffer.from(value).toString('base64url')]) variants.add(variant);
  };
  const contains = content => {
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
    return [...variants].some(variant => bytes.includes(variant));
  };
  return { add, contains, assertSafe: content => { if (contains(content)) reject('证据包含凭据，已阻止写出。'); } };
}

function collectCredentials(value, guard) {
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (omitFromBody(key) && typeof child === 'string' && !child.includes('{{')) guard.add(child);
      else collectCredentials(child, guard);
    }
  }
}

function collectHeaderCredentials(headers, guard) {
  for (const [rawName, value] of headers) {
    const name = rawName.toLowerCase();
    if (safeHeaders.has(name)) continue;
    guard.add(value);
    if (name === 'authorization' || name === 'proxy-authorization') guard.add(value.match(/^\S+\s+(.+)$/)?.[1]);
  }
}

function collectProtocolCredentials(protocol, guard) {
  collectCredentials(protocol, guard);
  for (const stage of [protocol?.submit, protocol?.poll]) {
    collectHeaderCredentials(Object.entries(stage?.headers ?? {}).filter(([, value]) => typeof value === 'string' && !value.includes('{{')), guard);
  }
}

function evidenceBody(value, guard) {
  if (Array.isArray(value)) return value.map(item => evidenceBody(item, guard));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => {
    if (isReference(key)) {
      if (child != null && child !== '' && !(Array.isArray(child) && child.length === 0)) reject('协议正文包含参考图字段，本验证仅允许文生图。');
      return [];
    }
    if (omitFromBody(key)) {
      if (typeof child === 'string') guard.add(child);
      else collectCredentials(child, guard);
      return [];
    }
    return [[key, evidenceBody(child, guard)]];
  }));
}

function optionsFor(options) {
  if (!options.settings) reject('必须显式提供 --settings。');
  if (Boolean(options.send) !== Boolean(options.confirmPaidOnce) || (options.send && options.dryRun)) reject('真实发送必须同时提供 --send 与 --confirm-paid-once，且不得带 --dry-run。');
  if (options.providerId && options.providerName) reject('--provider-name 与 --provider-id 只能选一个。');
  const outRoot = path.win32.parse(options.out ?? '').root;
  if (!/^G:[\\/]$/i.test(outRoot) || /^[\\/]{2}/.test(options.out)) reject('--out 必须是 G 盘绝对路径。');
  const out = path.resolve(options.out);
  const aspect = options.aspect ?? '16:9';
  const parts = aspect.match(/^(\d{1,6}):(\d{1,6})$/);
  if (!parts || Number(parts[1]) === 0 || Number(parts[2]) === 0) reject('--aspect 必须是有效比例，例如 16:9。');
  const resolution = options.resolution ?? '4K';
  if (!['1K', '2K', '4K'].includes(resolution)) reject('--resolution 必须是 1K、2K 或 4K。');
  const prompt = options.prompt ?? defaultPrompt;
  if (typeof prompt !== 'string' || !prompt.trim()) reject('--prompt 不能为空。');
  return { ...options, out, aspect, ratio: Number(parts[1]) / Number(parts[2]), resolution, model: options.model ?? 'nano-banana-2.1', prompt };
}

function within(target, parent) {
  const relative = path.relative(parent, target);
  return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

async function outputDirectory(out) {
  if (process.platform !== 'win32' || !/^G:[\\/]$/i.test(path.parse(out).root)) reject('--out 必须是 Windows G 盘绝对路径。');
  const protectedDirs = [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).map(dir => path.resolve(dir));
  if (protectedDirs.some(dir => within(out, dir))) reject('--out 不可写入 AppData。');
  let ancestor = out;
  for (;;) {
    try {
      const realBase = await fs.realpath(ancestor);
      const resolved = path.resolve(realBase, path.relative(ancestor, out));
      if (!/^G:[\\/]$/i.test(path.parse(resolved).root) || protectedDirs.some(dir => within(resolved, dir))) reject('--out 实际目标须在 G 盘且不在 AppData。');
      await fs.mkdir(out, { recursive: true });
      break;
    } catch (error) {
      if (error?.code !== 'ENOENT' || path.dirname(ancestor) === ancestor) throw error;
      ancestor = path.dirname(ancestor);
    }
  }
  const resolved = await fs.realpath(out);
  if (!/^G:[\\/]$/i.test(path.parse(resolved).root) || protectedDirs.some(dir => within(resolved, dir))) reject('--out 实际目标须在 G 盘且不在 AppData。');
  if ((await fs.readdir(resolved)).length !== 0) reject('--out 必须是新目录或空目录，避免混入旧证据。');
  return resolved;
}

async function readSettings(file) {
  const handle = await fs.open(file, 'r');
  try {
    const first = await handle.stat({ bigint: true });
    const bytes = await handle.readFile();
    const last = await handle.stat({ bigint: true });
    if (first.mtimeNs !== last.mtimeNs || first.size !== last.size || BigInt(bytes.length) !== last.size) reject('读取时设置文件发生变化。');
    return { bytes, stamp: { sha256: createHash('sha256').update(bytes).digest('hex'), mtimeNs: String(last.mtimeNs) } };
  } finally {
    await handle.close();
  }
}

function powershellBytes(command, input, limit, message) {
  const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve, fail) => {
    const child = spawn(executable, ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop';${command}`], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = [];
    let count = 0;
    let failed = false;
    const timer = setTimeout(() => { failed = true; child.kill(); }, 30_000);
    child.stdout.on('data', chunk => {
      count += chunk.length;
      if (count > limit) { failed = true; child.kill(); }
      else chunks.push(chunk);
    });
    child.stdin.on('error', () => { failed = true; });
    child.on('error', () => { failed = true; });
    child.on('close', code => {
      clearTimeout(timer);
      if (failed || code !== 0 || count === 0) fail(new CheckError(message));
      else resolve(Buffer.concat(chunks));
    });
    child.stdin.end(input);
  });
}

async function decryptDpapi(value) {
  if (!/^dpapi:(?:[\da-f]{2})+$/i.test(value)) reject('选中的服务商没有有效的 DPAPI 密文。');
  const output = await powershellBytes(`
Add-Type -AssemblyName System.Security
$hex = [Console]::In.ReadToEnd()
$bytes = New-Object byte[] ($hex.Length / 2)
for ($index = 0; $index -lt $bytes.Length; $index++) { $bytes[$index] = [Convert]::ToByte($hex.Substring(2 * $index, 2), 16) }
$key = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::OpenStandardOutput().Write($key, 0, $key.Length)
`, Buffer.from(value.slice('dpapi:'.length), 'ascii'), 64 * 1024, 'Windows DPAPI 解密失败；未发送请求。');
  return output.toString('utf8');
}

async function rasterPreview(bytes) {
  const output = await powershellBytes(`
Add-Type -AssemblyName System.Drawing
$inputStream = New-Object System.IO.MemoryStream
[Console]::OpenStandardInput().CopyTo($inputStream)
$inputStream.Position = 0
$image = [System.Drawing.Image]::FromStream($inputStream, $false, $true)
$edge = [Math]::Max($image.Width, $image.Height)
if ($edge -lt 1 -or $edge -gt 16384 -or [long]$image.Width * $image.Height -gt 64000000) { throw 'image dimensions out of bounds' }
$scale = [Math]::Min([double]1, ${maxPreviewEdge} / [double]$edge)
$width = [Math]::Max(1, [int][Math]::Round($image.Width * $scale))
$height = [Math]::Max(1, [int][Math]::Round($image.Height * $scale))
$bitmap = [System.Drawing.Bitmap]::new($width, $height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
$graphics.DrawImage($image, 0, 0, $width, $height)
$graphics.Dispose()
$encoded = New-Object System.IO.MemoryStream
$bitmap.Save($encoded, [System.Drawing.Imaging.ImageFormat]::Png)
$outputStream = [Console]::OpenStandardOutput()
$writer = [System.IO.BinaryWriter]::new($outputStream)
$writer.Write([int]$image.Width)
$writer.Write([int]$image.Height)
$writer.Flush()
$encoded.WriteTo($outputStream)
$bitmap.Dispose()
$image.Dispose()
`, bytes, 12 * 1024 * 1024, 'Windows 无法解码返回的图片或生成预览；已保留原图。');
  if (output.length < 32 || output.toString('hex', 8, 16) !== '89504e470d0a1a0a' || Math.max(output.readUInt32BE(24), output.readUInt32BE(28)) > maxPreviewEdge) reject('预览不是长边不超过 1600 像素的 PNG；已保留原图。');
  return { dims: { w: output.readUInt32LE(0), h: output.readUInt32LE(4) }, png: output.subarray(8) };
}

class NodeFileReader {
  readAsDataURL(blob) {
    blob.arrayBuffer().then(buffer => {
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
      this.onload?.();
      this.onloadend?.();
    }, error => {
      this.error = error;
      this.onerror?.();
    });
  }
}

const stubs = {
  persist: 'export const loadJSON = hooks.storageRead, saveJSON = hooks.persistence;',
  cursorTheme: 'export const normalizeCursorStyle = value => value, applyCursorStyle = () => {};',
  localGgufStore: 'export const useLocalGguf = {getState: () => ({models: []})};',
  localAsrStore: 'export const useLocalAsr = {getState: () => ({})};',
  uiStore: 'export const toast = () => {};',
  logStore: 'export const registerSecretSource = () => {}, redactSecrets = value => value, sanitizeBody = value => value, shouldSkipLog = () => true, useRunLog = {getState: () => ({})};',
};
const instrument = (source, from, to) => {
  if (source.split(from).length !== 2) reject('产品观测点已变更，未执行验证。');
  return source.replace(from, to);
};

let bundled;
async function loadProduct(fetchImpl, hooks) {
  if (!bundled) bundled = (async () => {
    const esbuild = createRequire(require.resolve('vite'))('esbuild');
    const result = await esbuild.build({
      absWorkingDir: root, bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false, logLevel: 'silent',
      define: { 'import.meta.env.DEV': 'false' },
      stdin: { resolveDir: root, contents: `
export {normalizeForGrsaiCheck as normalize, useSettings, resolveModelCard} from './src/core/stores/settingsStore';
export {resolveImageSize} from './src/core/imageAutoSize';
export {generateImage} from './src/core/imageGeneration';
export {imageFamily} from './src/core/modelMeta';
export {IMAGE_TIER_MIN_EDGE, imageRequestNotice} from './src/core/imageInfo';
export {sniffImageMime} from './src/core/services/imageResult';
export {isGrsaiHost} from './src/core/grsaiHosts';
export {estimateCost} from './src/core/pricing';
export {compactError} from './src/core/errorText';
export {jsonPath} from './src/core/services/customProto';
export {privateHost} from './src/core/services/http';` },
      plugins: [{ name: 'read-only-grsai-check', setup(build) {
        build.onResolve({ filter: /(?:^|\/)(persist|cursorTheme|localGgufStore|localAsrStore|uiStore|logStore)(\.tsx?)?$/ }, args => ({ path: path.basename(args.path).replace(/\.tsx?$/, ''), namespace: 'qa-stub' }));
        build.onLoad({ filter: /.*/, namespace: 'qa-stub' }, args => ({ contents: stubs[args.path] }));
        build.onLoad({ filter: /(?:^|[\\/])(settingsStore|customProto|utils)\.ts$/ }, async args => {
          const relative = path.relative(root, args.path).replaceAll('\\', '/');
          if (!['src/core/stores/settingsStore.ts', 'src/core/services/customProto.ts', 'src/core/utils.ts'].includes(relative)) return;
          let contents = await fs.readFile(args.path, 'utf8');
          switch (relative) {
            case 'src/core/stores/settingsStore.ts': contents += '\nexport { normalize as normalizeForGrsaiCheck };'; break;
            case 'src/core/services/customProto.ts': contents = instrument(contents, 'return JSON.parse(text);', 'const parsed = JSON.parse(text); hooks.observeReply(method, parsed); return parsed;'); break;
            case 'src/core/utils.ts': contents = instrument(contents, 'const resp = await fetcher(src);', 'const resp = await hooks.observeDownload(src, () => fetcher(src));'); break;
          }
          return { contents, loader: 'ts', resolveDir: path.dirname(args.path) };
        });
      } }],
    });
    return result.outputFiles[0].text;
  })();
  const code = await bundled;
  const module = { exports: {} };
  const silent = Object.fromEntries(['debug', 'info', 'log', 'warn', 'error'].map(name => [name, () => {}]));
  new Function('module', 'exports', 'require', 'fetch', 'FileReader', 'console', 'hooks', code)(module, module.exports, require, fetchImpl, NodeFileReader, silent, hooks);
  return module.exports;
}

function selectProvider(raw, options, product) {
  if (!Array.isArray(raw.models?.providers)) reject('设置的 v4 下没有服务商列表。');
  const providers = raw.models.providers.filter(provider => options.providerId ? provider.id === options.providerId : provider.name === (options.providerName ?? 'grsai'));
  if (providers.length !== 1) reject('需选中唯一一家服务商；同名时请使用 --provider-id。');
  const [provider] = providers;
  if (!product.isGrsaiHost(provider.baseUrl)) reject('选中的主机不在 Grsai 名单里。');
  const url = new URL(provider.baseUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) reject('Grsai 验证仅接受无内嵌凭据的标准 HTTPS 服务地址。');
  const slot = provider.models?.image;
  if (!slot?.protocol?.startsWith('custom:') || !slot.models.includes(options.model)) reject('设定型号未绑定至该服务商的自定义图片协议。');
  if (product.imageFamily({ protocol: slot.protocol, model: options.model }) !== 'banana') reject('只验证 Banana 家族型号。');
  return { provider, origin: url.origin, oldProtocol: raw.customProtocols?.find(proto => proto.id === slot.protocol.slice(7)) };
}

function templateFields(protocol) {
  const body = protocol?.submit?.body ?? '';
  return Object.fromEntries(['aspectRatio', 'imageSize'].map(key => [key, body.match(new RegExp(`"${key}"\\s*:\\s*"([^"\\r\\n]*)"`))?.[1] ?? null]));
}

function writeEvidence(directory, name, value, guard) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
  guard.assertSafe(bytes);
  return fs.writeFile(path.join(directory, name), bytes, { flag: 'wx' });
}

function networkGuard(options, deps, guard, result, writeRequest) {
  const controller = new AbortController();
  const transport = deps.fetch ?? globalThis.fetch;
  let scope;
  let inspected = false;
  let downloading = false;
  let failure;
  let submitEnd;
  let downloadStart;

  const stop = message => {
    failure ??= new CheckError(message);
    controller.abort(failure);
    throw failure;
  };

  async function fetchImpl(input, init = {}) {
    const method = (init.method ?? 'GET').toUpperCase();
    if (method === 'POST' && result.checks.submitCount !== 0) {
      result.checks.blockedSecondSubmit = true;
      stop('blocked-second-submit：已在发出前拦下第二次 POST。');
    }
    controller.signal.throwIfAborted();
    if (!scope || typeof input !== 'string' && !(input instanceof URL)) stop('拒绝未识别的网络调用。');
    let url = new URL(input);
    const headers = new Headers(init.headers);
    collectHeaderCredentials(headers, guard);

    if (method === 'POST') {
      if (inspected || url.origin !== scope.origin || url.pathname !== submitPath || url.search || url.hash || url.username || url.password) stop('提交地址不是所选 Grsai 服务商的验证端点。');
      inspected = true;
      if (typeof init.body !== 'string') stop('无法核对最终提交的 JSON 正文。');
      let body;
      try { body = JSON.parse(init.body); } catch { stop('最终提交的正文不是 JSON。'); }
      const sanitized = evidenceBody(body, guard);
      const spec = scope.getSpec();
      await writeRequest({ hostname: url.hostname, path: url.pathname, method, body: sanitized, headerNames: [...headers.keys()].sort(), migration: scope.migration });
      if (body?.model !== options.model || body?.prompt !== options.prompt || body?.aspectRatio !== options.aspect || body?.imageSize !== options.resolution || !spec?.requestSpecKnown || spec.requestedAspect !== options.aspect || spec.requestedResolution !== options.resolution) stop('最终请求与选定型号、提示词或图像规格不一致，未提交。');
      if (!options.send) stop('dry-run：已核对最终正文，未发送。');
      init.signal?.throwIfAborted();
      const started = performance.now();
      result.checks.submitCount += 1;
      let response;
      try {
        response = await transport(url.href, { ...init, method, headers, redirect: 'manual' });
      } catch {
        stop('提交未拿到 HTTP 响应，结果未知；未重试。');
      } finally {
        submitEnd = performance.now();
        result.timing.submitMs = Math.round(submitEnd - started);
      }
      result.httpStatus = response.status;
      if (!response.ok) stop(`Grsai 提交返回 HTTP ${response.status}；未重试。`);
      return response;
    }

    if (method !== 'GET' || result.checks.submitCount !== 1 || !submitEnd) stop('拒绝提交以外的非 GET 请求或过早的读取。');
    if (downloading) {
      for (const name of [...headers.keys()]) if (!safeHeaders.has(name)) headers.delete(name);
    }
    const signal = AbortSignal.any([controller.signal, ...(init.signal ? [init.signal] : []), ...(downloading ? [AbortSignal.timeout(90_000)] : [])]);
    for (let redirects = 0; ; redirects += 1) {
      if (url.protocol !== 'https:' || url.username || url.password || url.port || scope.privateHost(url) || !url.hostname.includes('.') || !downloading && url.origin !== scope.origin) stop('拒绝非公开 HTTPS 结果地址或跨服务商轮询。');
      signal.throwIfAborted();
      let response;
      try { response = await transport(url.href, { ...init, method, headers, signal, redirect: 'manual' }); }
      catch { stop(downloading ? '结果下载未拿到 HTTP 响应；未重试。' : '轮询未拿到 HTTP 响应；未重试。'); }
      const location = response.headers.get('location');
      if (downloading && redirects < 4 && location && [301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        url = new URL(location, url);
        continue;
      }
      if (!response.ok) stop(`${downloading ? '结果下载' : '轮询'}返回 HTTP ${response.status}；未重试。`);
      if (downloading && !guard.contains(url.hostname)) result.resultHost = url.hostname;
      return response;
    }
  }

  return {
    arm: config => { scope = config; }, fetchImpl,
    signal: controller.signal, failure: () => failure,
    observeReply(method, parsed) {
      if (method !== 'POST') return;
      const paths = [scope.taskIdPath, 'task_id', 'taskId', 'job_id', 'id', 'request_id', 'requestId', 'data.task_id', 'data.taskId', 'data.id', 'data.job_id'].filter(Boolean);
      for (const field of paths) {
        const taskId = scope.jsonPath(parsed, field)[0];
        if ((typeof taskId === 'string' || typeof taskId === 'number') && /^[\w.-]{1,256}$/.test(String(taskId)) && !guard.contains(String(taskId))) {
          result.taskId = String(taskId);
          break;
        }
      }
    },
    observeDownload(source, get) {
      if (!/^https?:/i.test(source)) stop('拒绝非 HTTPS 图片下载。');
      downloading = true;
      downloadStart ??= performance.now();
      return get();
    },
    finish() {
      if (submitEnd === undefined) return;
      const finished = performance.now();
      result.timing.waitMs = Math.round((downloadStart ?? finished) - submitEnd);
      result.timing.downloadMs = downloadStart === undefined ? 0 : Math.round(finished - downloadStart);
    },
  };
}

async function inspectImage(product, source, options, spec, result, save, guard) {
  if (!/^data:[^,]*;base64,/i.test(source)) reject('软件未返回可保存的原始图片字节。');
  const mime = product.sniffImageMime(source);
  if (!Object.hasOwn(extensions, mime)) reject('返回字节的文件头不是受支持的位图。');
  guard.assertSafe(source);
  const bytes = Buffer.from(source.slice(source.indexOf(',') + 1), 'base64');
  await save(`original.${extensions[mime]}`, bytes);
  result.image = { bytes: bytes.length, mime };
  const { dims, png } = await rasterPreview(bytes);
  const longEdge = Math.max(dims.w, dims.h);
  const ratio = dims.w / dims.h;
  Object.assign(result.image, { width: dims.w, height: dims.h, longEdge, ratio, aspectDeviation: Math.abs(ratio / options.ratio - 1) });
  const meetsAspect = Math.abs(Math.log(ratio / options.ratio)) <= 0.02;
  const meetsRequestedTier = longEdge >= product.IMAGE_TIER_MIN_EDGE[options.resolution];
  result.verdict = { meets4K: longEdge >= product.IMAGE_TIER_MIN_EDGE['4K'], meetsRequestedTier, meetsAspect, notice: product.imageRequestNotice(spec, dims) ?? null };
  await save('preview.png', png);
  result.status = meetsAspect && meetsRequestedTier ? 'passed' : 'spec-mismatch';
}

export async function runGrsaiRealCheck(options = {}, deps = {}) {
  const guard = credentialGuard();
  const result = {
    status: 'failed', httpStatus: null, taskId: null, resultHost: null,
    timing: { submitMs: null, waitMs: null, downloadMs: null }, image: null, verdict: null, estimateCost: null,
    checks: { settingsBefore: null, settingsAfter: null, settingsUnchanged: null, persistenceWrites: 0, submitCount: 0, blockedSecondSubmit: false },
  };
  let opts, directory, request, product, wire, spec;
  let phase = '无法准备验证；未发送请求。';
  const save = (name, value) => writeEvidence(directory, name, value, guard);
  const setError = error => {
    result.status = 'failed';
    const text = error instanceof CheckError && !guard.contains(error.message) ? error.message : phase;
    result.error = product?.compactError(text) ?? text;
  };
  try {
    opts = optionsFor(options);
    directory = await outputDirectory(opts.out);
    phase = '无法读取指定的 v4 设置文件；未发送请求。';
    const { bytes, stamp } = await readSettings(opts.settings);
    result.checks.settingsBefore = stamp;
    const raw = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')).v4;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) reject('指定文件缺少 v4 设置。');

    phase = '无法载入产品生图模块或解析选定协议；未发送请求。';
    wire = networkGuard(opts, deps, guard, result, async record => {
      await save('request.json', record);
      request = record;
    });
    product = await loadProduct(wire.fetchImpl, {
      storageRead: () => reject('验证模块尝试访问未授权的设置存储。'),
      persistence: () => { result.checks.persistenceWrites += 1; reject('验证模块尝试写入持久化存储。'); },
      observeReply: wire.observeReply,
      observeDownload: wire.observeDownload,
    });
    const { provider, origin, oldProtocol } = selectProvider(raw, opts, product);
    guard.add(provider.apiKey);
    collectProtocolCredentials(oldProtocol, guard);
    const settings = product.normalize(raw);
    settings.retry = { ...settings.retry, idempotentMax: 0, submitMax: 0, fallbackImage: '', fallbackVideo: '', fallbackAudio: '' };
    settings.network = { ...settings.network, directAll: true };
    for (const configured of settings.models.providers) configured.route = { mode: 'direct' };
    product.useSettings.setState({ settings });
    const card = product.resolveModelCard('image', `${provider.id}::${opts.model}`);
    if (card.id !== provider.id || card.model !== opts.model || new URL(card.baseUrl).origin !== origin || !card.protocol.startsWith('custom:')) reject('软件解析结果偏离显式选择；不回退其他模型。');
    const protocol = settings.customProtocols.find(candidate => candidate.id === card.protocol.slice(7));
    if (!protocol) reject('归一化后缺少选中型号的协议。');
    collectProtocolCredentials(protocol, guard);
    const before = templateFields(oldProtocol);
    const after = templateFields(protocol);
    const migration = { applied: before.aspectRatio !== after.aspectRatio || before.imageSize !== after.imageSize, before, after };
    result.estimateCost = { amount: product.estimateCost(card.model, { images: 1 }, card), currency: 'CNY' };

    phase = '无法解密选中服务商的密钥；未发送请求。';
    const apiKey = opts.send ? await (deps.decrypt ?? decryptDpapi)(provider.apiKey) : dryKey;
    if (typeof apiKey !== 'string' || !apiKey.trim() || /[\r\n\0]/.test(apiKey)) reject('选中服务商没有可用的密钥。');
    guard.add(apiKey);
    card.apiKey = apiKey;

    phase = '画布生图链路未取得可用结果；未重试。';
    wire.arm({ origin, migration, getSpec: () => spec, taskIdPath: protocol.taskIdPath, jsonPath: product.jsonPath, privateHost: product.privateHost });
    const { size, aspect } = product.resolveImageSize(card, { size: 'default', aspect: opts.aspect, resolution: opts.resolution }, null, false);
    let outputs;
    try {
      outputs = await product.generateImage(card, {
        prompt: opts.prompt, n: 1, size, aspect, resolution: opts.resolution,
        selectedAspect: opts.aspect, selectedResolution: opts.resolution,
        signal: wire.signal, onRequestSpec: known => { spec = known; },
      });
    } catch (error) {
      if (opts.send || !request || wire.failure()?.message !== 'dry-run：已核对最终正文，未发送。') throw wire.failure() ?? error;
    } finally {
      wire.finish();
    }
    if (!opts.send && request) result.status = 'dry-run';
    else {
      if (wire.failure()) throw wire.failure();
      if (result.checks.submitCount !== 1 || outputs?.length !== 1) reject('未得到恰好一次提交及一张图片；不补跑。');
      phase = '无法写出或检查图片证据；未重试。';
      await inspectImage(product, outputs[0], opts, spec, result, save, guard);
    }
  } catch (error) {
    setError(error);
  } finally {
    if (result.checks.settingsBefore) {
      try {
        const { stamp } = await readSettings(opts.settings);
        result.checks.settingsAfter = stamp;
        result.checks.settingsUnchanged = stamp.sha256 === result.checks.settingsBefore.sha256 && stamp.mtimeNs === result.checks.settingsBefore.mtimeNs;
      } catch {
        result.checks.settingsUnchanged = false;
      }
      if (!result.checks.settingsUnchanged) setError(new CheckError('前后设置文件的 SHA-256 或 mtime 不一致，或无法完成复核。'));
    }
    if (result.checks.persistenceWrites !== 0) setError(new CheckError('发现被拦下的持久化写入尝试。'));
    if (directory) {
      try { await save('result.json', result); }
      catch (error) { phase = '无法安全写出 result.json。'; setError(error); }
    }
  }
  const exitCode = result.status === 'failed' ? 1 : result.status === 'spec-mismatch' ? 2 : 0;
  const line = `Grsai: ${result.status} · POST ${result.checks.submitCount}${result.error ? ` · ${result.error}` : ''}\n`;
  if (!guard.contains(line)) (deps.stdout ?? (text => process.stdout.write(text)))(line);
  return { exitCode, request: request ?? null, result };
}

function cliOptions(args) {
  const values = { '--settings': 'settings', '--provider-name': 'providerName', '--provider-id': 'providerId', '--model': 'model', '--aspect': 'aspect', '--resolution': 'resolution', '--prompt': 'prompt', '--out': 'out' };
  const switches = { '--dry-run': 'dryRun', '--send': 'send', '--confirm-paid-once': 'confirmPaidOnce' };
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    const field = (Object.hasOwn(values, flag) && values[flag]) || (Object.hasOwn(switches, flag) && switches[flag]);
    if (!field || Object.hasOwn(options, field)) reject('存在未知或重复的参数。');
    if (Object.hasOwn(switches, flag)) options[field] = true;
    else {
      const value = args[index += 1];
      if (!value || value.startsWith('--')) reject('有参数缺少值。');
      options[field] = value;
    }
  }
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let options;
  try { options = cliOptions(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`Grsai: ${error instanceof CheckError ? error.message : '无法解析命令行参数。'}\n`); process.exitCode = 1; }
  if (options) process.exitCode = (await runGrsaiRealCheck(options)).exitCode;
}
