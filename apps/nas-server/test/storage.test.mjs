import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { request } from 'node:http';
import { fixture } from './fixture.mjs';

const hashOf = value => createHash('sha256').update(value).digest('hex');
const auth = token => ({ Authorization: 'Bearer ' + token });

test('工作区隔离、团队共享、版本冲突、资产分片与 Blob 校验', async t => {
  const f = await fixture(t);
  const a = await f.user('storage-a'), b = await f.user('storage-b');
  const team = await f.call('POST', '/api/admin/teams', { name: '共享设计空间' }, f.admin);
  const teamId = team.data.id;
  for (const user of [a, b]) {
    const bind = await f.call('POST', '/api/admin/teams/' + teamId + '/members', { userId: user.id }, f.admin);
    assert.ok(bind.status < 300);
  }
  const personal = '/api/workspace/user:' + a.id;
  const shared = '/api/workspace/team:' + teamId;
  const key = '/store/canvas/board';
  assert.equal((await f.call('PUT', personal + key, { expectedRev: 0, value: '草稿' }, b.token)).status, 403);
  assert.equal((await f.call('GET', personal + key, undefined, b.token)).status, 403);
  assert.equal((await f.call('PUT', shared + key, { expectedRev: 0, value: '团队画布' }, a.token)).data.rev, 1);
  assert.deepEqual((await f.call('GET', shared + key, undefined, b.token)).data, { value: '团队画布', rev: 1 });
  const writes = await Promise.all([a, b].map(u => f.call('PUT', shared + key, { expectedRev: 1, value: u.id }, u.token)));
  assert.deepEqual(writes.map(x => x.status).sort(), [200, 409]);
  assert.equal(writes.find(x => x.status === 409).data.rev, 2);

  const bytes = Buffer.from('0123456789'), hash = hashOf(bytes);
  const first = await fetch(f.url + shared + '/assets', { method: 'POST', headers: auth(a.token), body: bytes });
  assert.equal(first.status, 201);
  assert.equal((await first.json()).assetId, hash);
  const media = f.url + shared + '/assets/' + hash;
  const range = await fetch(media, { headers: { ...auth(b.token), Range: 'bytes=3-6' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-range'), 'bytes 3-6/10');
  assert.equal(await range.text(), '3456');
  const unsatisfied = await fetch(media, { headers: { ...auth(a.token), Range: 'bytes=10-' } });
  assert.equal(unsatisfied.status, 416);
  assert.equal(unsatisfied.headers.get('content-range'), 'bytes */10');
  const token = (await f.call('POST', shared + '/transfer-tokens', { assetId: hash }, b.token)).data;
  assert.equal((await f.call('DELETE', '/api/admin/teams/' + teamId + '/members', { userId: b.id }, f.admin)).status, 200);
  assert.equal((await fetch(f.url + token.downloadUrl)).status, 403);
  assert.equal((await fetch(f.url + token.uploadUrl, { method: 'POST', body: bytes })).status, 403);
  const blob = f.url + personal + '/blobs/' + hash;
  const put = body => fetch(blob, { method: 'PUT', headers: auth(a.token), body });
  assert.equal((await put('bad')).status, 422);
  assert.equal((await put(bytes)).status, 201);
  assert.equal((await put(bytes)).status, 200);
  assert.equal(await (await fetch(blob, { headers: auth(a.token) })).text(), bytes.toString());
  assert.equal((await fetch(blob, { headers: auth(b.token) })).status, 403);
});

test('直传资产限定空间，上传限次、大小和剩余额度，下载支持多段续传', async t => {
  const f = await fixture(t, { spaceQuotaBytes: 16 });
  const a = await f.user('bridge-user');
  const space = '/api/workspace/user:' + a.id;
  const issue = body => f.call('POST', space + '/transfer-tokens', body, a.token);
  const grant = (await issue({ maxBytes: 4 })).data;
  const post = (path, body) => fetch(f.url + path, { method: 'POST', body });
  const invalid = grant.uploadUrl.slice(0, -1) + (grant.uploadUrl.endsWith('A') ? 'B' : 'A');
  assert.equal((await post(invalid, 'abcd')).status, 403);
  const upload = await post(grant.uploadUrl, 'abcd');
  assert.equal(upload.status, 201);
  assert.equal((await post(grant.uploadUrl, 'xxxx')).status, 403);
  const { assetId } = await upload.json();
  const download = (await issue({ assetId })).data.downloadUrl;
  for (const [range, expected] of [['bytes=0-1', 'ab'], ['bytes=-2', 'cd']]) {
    const result = await fetch(f.url + download, { headers: { Range: range } });
    assert.equal(result.status, 206);
    assert.equal(await result.text(), expected);
  }
  assert.equal((await post((await issue({ maxBytes: 1 })).data.uploadUrl, 'oversize')).status, 413);
  assert.equal((await post((await issue({})).data.uploadUrl, '0123456789abc')).status, 413);
  f.db.prepare('UPDATE transfer_grants SET expiresAt=0').run();
  assert.equal((await fetch(f.url + download)).status, 403);
});

test('镜像校验后原子替换、缓存预算、206 和路径限制', async t => {
  const f = await fixture(t, { mirrorBudgetBytes: 10 });
  const u = await f.user('mirror-user');
  const bytes = Buffer.from('package');
  const path = 'weights/base.bin';
  const upload = (token, body, sha256 = hashOf(body)) => fetch(f.url + '/api/admin/mirrors/upload?path=' + encodeURIComponent(path), {
    method: 'POST', headers: { ...auth(token), 'X-Content-SHA256': sha256, 'X-File-Size': String(body.length) }, body,
  });
  assert.equal((await upload(u.token, bytes)).status, 403);
  assert.equal((await upload(f.admin, bytes)).status, 201);
  assert.equal((await upload(f.admin, Buffer.from('wrong'), hashOf(bytes))).status, 422);
  assert.equal((await upload(f.admin, Buffer.alloc(11))).status, 413);
  const manifest = (await f.call('GET', '/api/mirrors/manifest', undefined, u.token)).data;
  assert.equal(manifest.nasMirror.baseUrlPath, '/api/mirrors');
  assert.equal(manifest.usedBytes, bytes.length);
  assert.deepEqual(manifest.files, [{ path, size: bytes.length, sha256: hashOf(bytes), url: '/api/mirrors/' + path }]);
  const result = await fetch(f.url + manifest.files[0].url, { headers: { ...auth(u.token), Range: 'bytes=1-3' } });
  assert.equal(result.status, 206);
  assert.equal(await result.text(), 'ack');
  // 使用原始 HTTP 路径，避免 URL 构造器提前移除上级目录。
  const server = new URL(f.url);
  const denied = await new Promise((resolve, reject) => {
    request({ hostname: server.hostname, port: server.port, path: '/api/mirrors/%2e%2e/db/.master.key',
      headers: auth(u.token) }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject).end();
  });
  assert.ok(denied === 400 || denied === 404);
  assert.equal((await f.call('DELETE', '/api/admin/mirrors/' + path, undefined, f.admin)).status, 200);
  assert.equal((await fetch(f.url + manifest.files[0].url, { headers: auth(u.token) })).status, 404);
});

