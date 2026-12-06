import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { link, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { check, directory, exclusive, receive, recoverDirectory, sendFile, StorageError, validName } from './files.mjs';
import { mirrors } from './mirrors.mjs';

const config = JSON.parse(readFileSync(new URL('../../../config/mirrors.default.json', import.meta.url), 'utf8'));
const defaultSpaceQuota = 10 * 1024 ** 3;
const shaPattern = /^[0-9a-f]{64}$/;
const blobPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export function initStorage(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_values (
      space TEXT NOT NULL, file TEXT NOT NULL, key TEXT NOT NULL, rev INTEGER NOT NULL,
      value TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY(space,file,key)
    );
    CREATE TABLE IF NOT EXISTS workspace_files (
      space TEXT NOT NULL, id TEXT NOT NULL, size INTEGER NOT NULL, type TEXT NOT NULL,
      PRIMARY KEY(space,id)
    );
    CREATE TABLE IF NOT EXISTS transfer_grants (
      nonce TEXT PRIMARY KEY, action TEXT NOT NULL, userId TEXT NOT NULL REFERENCES users(id),
      space TEXT NOT NULL, asset TEXT, maxBytes INTEGER NOT NULL, expiresAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS transfer_grants_expiry ON transfer_grants(expiresAt);
    CREATE TABLE IF NOT EXISTS mirror_hashes (
      path TEXT PRIMARY KEY, stamp TEXT NOT NULL, sha256 TEXT NOT NULL
    );
  `);
}

function access(db, userId, space) {
  const active = userId && db.prepare('SELECT 1 FROM users WHERE id=? AND disabled=0').get(userId);
  const team = typeof space === 'string' && space.startsWith('team:') &&
    db.prepare('SELECT 1 FROM members WHERE teamId=? AND userId=?').get(space.slice(5), userId || '');
  check(active && (space === 'user:' + userId || team), 403, '您没有权限访问这个空间。');
}

function available(ctx, space) {
  const { used } = ctx.db.prepare(`SELECT
    COALESCE((SELECT SUM(bytes) FROM workspace_values WHERE space=?),0) +
    COALESCE((SELECT SUM(size) FROM workspace_files WHERE space=?),0) AS used`).get(space, space);
  return (ctx.options.spaceQuotaBytes ?? defaultSpaceQuota) - used;
}

function stored(ctx, space, id) {
  return ctx.db.prepare('SELECT size,type FROM workspace_files WHERE space=? AND id=?').get(space, id);
}

// 磁盘和索引始终保存完整摘要。短引用只在所属空间内解析，出现歧义时拒绝读写。
function fullHash(ctx, space, hash) {
  if (hash.length === 64) return hash;
  const matches = ctx.db.prepare('SELECT id FROM workspace_files WHERE space=? AND id GLOB ? LIMIT 2')
    .all(space, hash + '*');
  check(matches.length <= 1, 409, '文件摘要前缀冲突。');
  return matches[0]?.id;
}

function folder(ctx, space, create) {
  const key = createHash('sha256').update(space).digest('hex');
  return directory(ctx.options.dataDir, ['storage', key], create);
}

async function download(ctx, space, id, immutable = true) {
  check(shaPattern.test(id), 404, '文件不存在。');
  const entry = stored(ctx, space, id);
  check(entry, 404, '文件不存在。');
  return sendFile(ctx, join(await folder(ctx, space, false), id), entry.type, { immutable });
}

function mediaType(header) {
  const base = String(header ?? '').split(';')[0].trim().toLowerCase();
  return /^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm|quicktime)|audio\/(mpeg|wav|ogg|mp4)|application\/pdf)$/.test(base)
    ? base : 'application/octet-stream';
}

async function upload(ctx, space, userId, expectedHash, grant) {
  return exclusive(join(ctx.options.dataDir, space), async () => {
    access(ctx.db, userId, space);
    const parent = await folder(ctx, space, true);
    await recoverDirectory(ctx.db, parent, name => shaPattern.test(name) && !stored(ctx, space, name));
    const resolved = expectedHash && fullHash(ctx, space, expectedHash);
    const previous = resolved && stored(ctx, space, resolved);
    const limit = Math.min(available(ctx, space) + (previous?.size || 0), grant?.maxBytes ?? Infinity);
    if (grant) {
      const consumed = ctx.db.prepare('DELETE FROM transfer_grants WHERE nonce=? AND expiresAt>?').run(grant.nonce, Date.now());
      check(consumed.changes === 1, 403, '直传凭证已使用或过期。');
    }
    const file = await receive(ctx.req, parent, limit);
    try {
      check(!expectedHash || file.sha256.startsWith(expectedHash), 422, '文件 SHA-256 校验失败。');
      check(!resolved || file.sha256 === resolved, 409, '文件摘要前缀冲突。');
      access(ctx.db, userId, space);
      const existing = stored(ctx, space, file.sha256);
      if (!existing) {
        check(file.size <= available(ctx, space), 413, '空间剩余额度不足。');
        // 先发布完整文件再写索引。进程异常时同一哈希可在重试时认领。
        try { await link(file.path, join(parent, file.sha256)); }
        catch (error) { if (error.code !== 'EEXIST') throw error; }
        ctx.db.prepare('INSERT INTO workspace_files VALUES(?,?,?,?)')
          .run(space, file.sha256, file.size, mediaType(ctx.req.headers['content-type']));
      }
      ctx.json(existing ? 200 : 201, { assetId: file.sha256, hash: file.sha256, size: file.size });
    } finally { await unlink(file.path); }
  });
}

async function values(ctx, space, file, key) {
  check(validName(file) && validName(key), 400, '存储文件名或键名无效。');
  const { db, req, user } = ctx;
  const current = () => db.prepare('SELECT value,rev,bytes FROM workspace_values WHERE space=? AND file=? AND key=?')
    .get(space, file, key);
  if (req.method === 'GET') {
    const item = current();
    check(item, 404, '该条目尚未保存。');
    return ctx.json(200, { value: JSON.parse(item.value), rev: item.rev });
  }
  check(req.method === 'PUT', 405, '请求方式不支持。');
  const input = await ctx.body();
  check(input && Object.hasOwn(input, 'value') && Number.isSafeInteger(input.expectedRev) && input.expectedRev >= 0,
    400, '请提供内容和读取时的版本号，首次写入用 0。');
  return exclusive(join(ctx.options.dataDir, space), () => {
    access(db, user.id, space);
    const entry = current();
    const rev = entry?.rev ?? 0;
    if (rev !== input.expectedRev) return ctx.json(409, { code: 'REV_CONFLICT', message: '内容已更新，请读取最新版本后再保存。', rev });
    const value = JSON.stringify(input.value);
    const bytes = Buffer.byteLength(value);
    check(bytes <= available(ctx, space) + (entry?.bytes ?? 0), 413, '空间剩余额度不足。');
    db.prepare('INSERT OR REPLACE INTO workspace_values VALUES(?,?,?,?,?,?)')
      .run(space, file, key, rev + 1, value, bytes);
    ctx.json(200, { rev: rev + 1 });
  });
}

function signature(masterKey, nonce) {
  return createHmac('sha256', masterKey).update('momo-transfer-v1:' + nonce).digest('base64url');
}

async function issue(ctx, space) {
  const input = await ctx.body();
  const maxBytes = input?.maxBytes ?? (ctx.options.spaceQuotaBytes ?? defaultSpaceQuota);
  const asset = input?.assetId;
  check(Number.isSafeInteger(maxBytes) && maxBytes >= 0, 400, '直传文件大小限制无效。');
  if (asset !== undefined) check(typeof asset === 'string' && shaPattern.test(asset) && stored(ctx, space, asset), 404, '需要下载的资产不存在。');
  access(ctx.db, ctx.user.id, space);
  const expiresAt = Date.now() + 600_000;
  ctx.db.prepare('DELETE FROM transfer_grants WHERE expiresAt<=?').run(Date.now());
  const issueOne = action => {
    const nonce = randomBytes(24).toString('base64url');
    ctx.db.prepare('INSERT INTO transfer_grants VALUES(?,?,?,?,?,?,?)')
      .run(nonce, action, ctx.user.id, space, asset ?? null, maxBytes, expiresAt);
    return '/api/transfer/' + action + '/' + nonce + '.' + signature(ctx.masterKey, nonce);
  };
  ctx.json(201, { expiresAt, uploadUrl: issueOne('upload'), ...(asset ? { downloadUrl: issueOne('download') } : {}) });
}

async function transfer(ctx) {
  const [, , action, token] = ctx.parts;
  check(ctx.parts.length === 4 && ((action === 'download' && ['GET', 'HEAD'].includes(ctx.req.method)) ||
    (action === 'upload' && ctx.req.method === 'POST')), 405, '直传请求方式不支持。');
  const match = /^([\w-]{32})\.([\w-]{43})$/.exec(token);
  check(match && timingSafeEqual(Buffer.from(match[2]), Buffer.from(signature(ctx.masterKey, match[1]))), 403, '直传凭证无效。');
  const grant = ctx.db.prepare('SELECT * FROM transfer_grants WHERE nonce=? AND action=? AND expiresAt>?').get(match[1], action, Date.now());
  check(grant, 403, '直传凭证无效或已过期。');
  access(ctx.db, grant.userId, grant.space);
  if (action === 'download') return download(ctx, grant.space, grant.asset, false);
  return upload(ctx, grant.space, grant.userId, undefined, grant);
}

async function workspace(ctx) {
  const [, , space, kind, first, second] = ctx.parts;
  access(ctx.db, ctx.user?.id, space);
  const n = ctx.parts.length;
  if (kind === 'store' && n === 6) return values(ctx, space, first, second);
  if (kind === 'assets' && n === 4 && ctx.req.method === 'POST') return upload(ctx, space, ctx.user.id);
  if (kind === 'blobs' && n === 5 && ctx.req.method === 'PUT') {
    check(blobPattern.test(first), 400, 'Blob 需要使用 40 或 64 位小写十六进制 SHA-256。');
    return upload(ctx, space, ctx.user.id, first);
  }
  if (['assets', 'blobs'].includes(kind) && n === 5 && ['GET', 'HEAD'].includes(ctx.req.method)) {
    if (kind === 'assets') return download(ctx, space, first);
    check(blobPattern.test(first), 404, '文件不存在。');
    return download(ctx, space, fullHash(ctx, space, first));
  }
  if (kind === 'transfer-tokens' && n === 4 && ctx.req.method === 'POST') return issue(ctx, space);
  throw new StorageError(404, '工作区接口不存在。');
}

async function adminUserContent(ctx) {
  check(ctx.user?.role === 'admin', 403, '此操作需要管理员权限。');
  const userId = ctx.parts[3];
  check(typeof userId === 'string' && userId.trim(), 400, '用户标识无效。');
  const target = ctx.db.prepare('SELECT id,username FROM users WHERE id=?').get(userId);
  check(target, 404, '用户不存在。');
  const space = 'user:' + target.id;
  if (ctx.req.method === 'GET') {
    const vals = ctx.db.prepare('SELECT file,key,value,bytes FROM workspace_values WHERE space=?').all(space);
    const fileStat = ctx.db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(size),0) AS bytes FROM workspace_files WHERE space=?').get(space);
    const boards = [];
    let valueBytes = 0;
    for (const row of vals) {
      valueBytes += Number(row.bytes || 0);
      if (row.file === 'boards' || row.key === 'boards' || row.key === 'state') {
        try {
          const parsed = JSON.parse(row.value);
          const map = parsed?.boards && typeof parsed.boards === 'object' ? parsed.boards : (parsed?.meta?.id ? { [parsed.meta.id]: parsed } : null);
          if (map) {
            for (const [bid, b] of Object.entries(map)) {
              if (!b || typeof b !== 'object') continue;
              boards.push({
                id: b.meta?.id || bid,
                name: b.meta?.name || '未命名画布',
                nodeCount: Array.isArray(b.nodes) ? b.nodes.length : 0,
                updatedAt: Number(b.meta?.updatedAt || 0),
                storeFile: row.file,
                storeKey: row.key,
              });
            }
          }
        } catch {}
      }
    }
    return ctx.json(200, {
      userId: target.id,
      username: target.username,
      space,
      boards: boards.sort((a, b) => b.updatedAt - a.updatedAt),
      storeEntries: vals.length,
      storeBytes: valueBytes,
      fileCount: Number(fileStat?.count || 0),
      fileBytes: Number(fileStat?.bytes || 0),
      totalBytes: valueBytes + Number(fileStat?.bytes || 0),
    });
  }
  check(ctx.req.method === 'DELETE', 405, '请求方式不支持。');
  const url = new URL(ctx.req.url, 'http://localhost');
  const boardId = url.searchParams.get('boardId');
  return exclusive(join(ctx.options.dataDir, space), async () => {
    if (boardId) {
      const rows = ctx.db.prepare('SELECT file,key,rev,value FROM workspace_values WHERE space=?').all(space);
      let removed = 0;
      for (const row of rows) {
        try {
          const parsed = JSON.parse(row.value);
          if (parsed?.boards && typeof parsed.boards === 'object' && Object.hasOwn(parsed.boards, boardId)) {
            delete parsed.boards[boardId];
            if (Array.isArray(parsed.openOrder)) parsed.openOrder = parsed.openOrder.filter(x => x !== boardId);
            if (parsed.activeId === boardId) parsed.activeId = parsed.openOrder?.[0] || Object.keys(parsed.boards)[0] || '';
            const nextStr = JSON.stringify(parsed);
            ctx.db.prepare('UPDATE workspace_values SET value=?,bytes=?,rev=? WHERE space=? AND file=? AND key=?')
              .run(nextStr, Buffer.byteLength(nextStr), row.rev + 1, space, row.file, row.key);
            removed++;
          }
        } catch {}
      }
      return ctx.json(200, { ok: true, removedBoards: removed });
    }
    ctx.db.prepare('DELETE FROM workspace_values WHERE space=?').run(space);
    ctx.db.prepare('DELETE FROM workspace_files WHERE space=?').run(space);
    ctx.db.prepare('DELETE FROM transfer_grants WHERE space=?').run(space);
    const key = createHash('sha256').update(space).digest('hex');
    await rm(join(ctx.options.dataDir, 'storage', key), { recursive: true, force: true }).catch(() => undefined);
    return ctx.json(200, { ok: true, clearedAll: true });
  });
}

export async function handleStorage(ctx) {
  const [, area, resource, , sub] = ctx.parts;
  try {
    if (area === 'workspace') await workspace(ctx);
    else if (area === 'transfer') await transfer(ctx);
    else if (area === 'admin' && resource === 'users' && sub === 'content' && ctx.parts.length === 5) await adminUserContent(ctx);
    else if (area === 'mirrors' || (area === 'admin' && resource === 'mirrors')) await mirrors(ctx, config);
    else return false;
  } catch (error) {
    if (ctx.res.headersSent) { ctx.res.destroy(); return true; }
    if (error instanceof StorageError) ctx.json(error.status, { message: error.message });
    else if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) ctx.json(404, { message: '文件不存在。' });
    else if (error.code === 'ENOSPC') ctx.json(507, { message: '磁盘空间不足。' });
    else throw error;
  }
  return true;
}

