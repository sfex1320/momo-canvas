import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, unlink } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

export class StorageError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function check(condition, status, message) {
  if (!condition) throw new StorageError(status, message);
}

export function validName(name) {
  // 同时适配群晖和开发用 Windows，保留内部临时文件命名空间。
  return typeof name === 'string' && name.length > 0 && name.length <= 200 &&
    !name.startsWith('.') && !/[. ]$/.test(name) &&
    !/[\x00-\x1f\x7f<>:"/\\|?*%]/u.test(name) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name);
}

export async function directory(root, names, create) {
  let path = root;
  for (const name of names) {
    check(validName(name), 400, '目录名称无效。');
    path = join(path, name);
    if (create) {
      try { await mkdir(path, { mode: 0o700 }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    check((await lstat(path)).isDirectory(), 404, '目录不存在。');
  }
  return path;
}

export async function regular(path) {
  check((await lstat(path)).isFile(), 404, '文件不存在。');
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    check((await file.stat()).isFile(), 404, '文件不存在。');
    return file;
  } catch (error) {
    await file.close();
    throw error;
  }
}

export async function receive(req, parent, limit, verify = {}) {
  const length = req.headers['content-length'];
  if (length !== undefined) check(Number.isSafeInteger(Number(length)) && Number(length) <= limit, 413, '文件超出空间剩余额度或上传上限。');
  const path = join(parent, '.upload-' + randomUUID());
  const out = await open(path, 'wx', 0o600);
  const digest = createHash('sha256');
  let size = 0;
  try {
    // 超额时仍可发送具体的 HTTP 错误，避免销毁请求时连带关闭响应。
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      check(size <= limit, 413, '文件超出空间剩余额度或上传上限。');
      await out.writeFile(chunk);
      digest.update(chunk);
    }
    const sha256 = digest.digest('hex');
    check(verify.size === undefined || size === verify.size, 422, '实际字节数与声明大小不一致。');
    check(verify.sha256 === undefined || sha256 === verify.sha256, 422, '文件 SHA-256 校验失败。');
    await out.sync();
    await out.close();
    return { path, size, sha256 };
  } catch (error) {
    await out.close();
    await unlink(path);
    throw error;
  }
}

export function downloadDisposition(req, defaultFilename = 'download') {
  const query = new URL(req.url, 'http://localhost').searchParams;
  if (query.get('download') !== '1') return undefined;
  const name = (query.get('filename') || defaultFilename).replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '_').trim();
  const shortName = Array.from(name).slice(0, 150).join('').replace(/^[. ]+|[. ]+$/g, '');
  const filename = shortName || 'download';
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
  return "attachment; filename*=UTF-8''" + encoded;
}

export async function sendFile(ctx, path, mediaType = 'application/octet-stream', opts = {}) {
  const file = await regular(path);
  try {
    const { size } = await file.stat();
    let start = 0, end = size - 1;
    const range = ctx.req.headers.range;
    if (range !== undefined) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        if (match[1]) {
          start = Number(match[1]);
          if (match[2]) end = Math.min(Number(match[2]), end);
        } else {
          start = Math.max(0, size - Number(match[2]));
        }
      }
      if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || start > end) {
        ctx.res.setHeader('Content-Range', 'bytes */' + size);
        throw new StorageError(416, '请求的文件范围无效。');
      }
      ctx.res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    }
    if (opts.immutable === true) ctx.res.setHeader('Vary', 'Cookie, Authorization');
    ctx.res.writeHead(range ? 206 : 200, {
      'Content-Type': mediaType, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
      'Cache-Control': opts.immutable === true ? 'private, max-age=31536000, immutable' : 'private, no-store',
      'X-Content-Type-Options': 'nosniff', 'Content-Disposition': downloadDisposition(ctx.req) ?? 'attachment',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    });
    if (size && ctx.req.method !== 'HEAD') await pipeline(file.createReadStream({ start, end, highWaterMark: 512 * 1024 }), ctx.res);
    else ctx.res.end();
  } finally { await file.close(); }
}

// 单进程内同一空间的落盘与配额结算串行，其他空间可以同时上传。
const queues = new Map();
export async function exclusive(key, operation) {
  const previous = queues.get(key);
  let release;
  const done = new Promise(resolve => { release = resolve; });
  queues.set(key, done);
  try {
    if (previous) await previous;
    return await operation();
  } finally {
    release();
    if (queues.get(key) === done) queues.delete(key);
  }
}


// 仅在当前进程首次访问该目录、并已持有写入锁时回收中断的临时文件。
const recoveredDirectories = new WeakMap();
export async function recoverDirectory(db, parent, isUnindexed = () => false) {
  const recovered = recoveredDirectories.get(db) ?? new Set();
  recoveredDirectories.set(db, recovered);
  if (recovered.has(parent)) return;
  for (const entry of await readdir(parent, { withFileTypes: true })) {
    if (entry.isFile() && (/^\.upload-[0-9a-f-]{36}$/.test(entry.name) || isUnindexed(entry.name))) {
      await unlink(join(parent, entry.name));
    }
  }
  recovered.add(parent);
}
