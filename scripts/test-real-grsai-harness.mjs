import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { runGrsaiRealCheck } from './qa/real-grsai-image.mjs';

const evidence = fileURLToPath(new URL('../work/build-cache/gx-real/', import.meta.url));
const temp = path.join(evidence, 'tmp');
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = temp;
await fs.mkdir(temp, { recursive: true });
const runDir = await fs.mkdtemp(path.join(evidence, 'offline-'));
const settings = path.join(runDir, 'fixture-settings.json');
const model = 'nano-banana-2.1';
const host = 'grsai.dakka.com.cn';
const resultHost = 'cdn.example.invalid';
const secret = 'fixture-grsai/opaque+once=key';
const encrypted = 'dpapi:a0b10203';
const otherEncrypted = 'dpapi:00112233';
const protocolId = 'fixture-old-grsai';
const oldBody = '{"model":"{{model}}","prompt":"{{prompt}}","images":{{?images}}{{images}}{{/images}}{{^images}}[]{{/images}},"aspectRatio":"1:1","imageSize":"1K","replyType":"json"}';
const auth = { Authorization: 'Bearer {{apiKey}}', 'Content-Type': 'application/json' };
const provider = {
  id: 'grsai-fixture', name: 'grsai', baseUrl: `https://${host}`, apiKey: encrypted,
  models: { image: { protocol: `custom:${protocolId}`, models: [model, 'gpt-image-fixture'] } },
};
const fixture = { v4: {
  onboarding: { skipped: true, version: 1 },
  models: { providers: [provider, { ...provider, id: 'unselected', name: 'other', apiKey: otherEncrypted }] },
  customProtocols: [{
    id: protocolId, name: 'Grsai 生图', role: 'image', verifiedAt: 123,
    submit: { url: '{{baseUrl}}/v1/api/generate', method: 'POST', body: oldBody, headers: auth },
    resultPath: 'results[].url',
  }],
  retry: { submitMax: 4, idempotentMax: 4, fallbackImage: 'unselected::nano-banana-2.1' },
} };
await fs.writeFile(settings, JSON.stringify(fixture));
console.log(`离线 CLI 夹具：${settings}`);

function pngChunk(kind, payload) {
  const type = Buffer.from(kind);
  const header = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  header.writeUInt32BE(payload.length);
  checksum.writeUInt32BE(crc32(Buffer.concat([type, payload])));
  return Buffer.concat([header, type, payload, checksum]);
}

function png(width, height, metadata = '') {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), pngChunk('IHDR', header),
    ...(metadata ? [pngChunk('tEXt', Buffer.from(`note\0${metadata}`))] : []),
    pngChunk('IDAT', deflateSync(Buffer.alloc((width + 1) * height))), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function fingerprint(file) {
  return { sha256: createHash('sha256').update(await fs.readFile(file)).digest('hex'), mtimeNs: String((await fs.stat(file, { bigint: true })).mtimeNs) };
}

const options = { settings, providerName: 'grsai', model, aspect: '16:9', resolution: '4K' };
const paid = { send: true, confirmPaidOnce: true };
const attemptedGlobalFetch = [];
globalThis.fetch = async () => {
  attemptedGlobalFetch.push(true);
  throw new Error('Offline test forbids global fetch');
};

function fakeService(handler) {
  const requests = [];
  const decryptions = [];
  const printed = [];
  return { requests, decryptions, printed, deps: {
    decrypt: async value => { decryptions.push(value); assert(value === encrypted); return secret; },
    fetch: async (input, init) => {
      const url = new URL(String(input));
      const record = { url, method: init.method ?? 'GET', redirect: init.redirect, body: init.body, headers: new Headers(init.headers) };
      requests.push(record);
      return handler(record);
    },
    stdout: text => { printed.push(text); },
  } };
}

const resultUrl = `https://${resultHost}/out.png?signature=unreported-fixture-signature`;
const resultReply = (extra = {}) => Response.json({ results: [{ url: resultUrl }], ...extra });

async function variant(name, change) {
  const copy = structuredClone(fixture);
  change(copy.v4);
  const file = path.join(runDir, `${name}-settings.json`);
  await fs.writeFile(file, JSON.stringify(copy));
  return file;
}

async function safeOutputs(out, printed, extraBanned = []) {
  const files = await fs.readdir(out);
  const banned = [secret, encrypted, otherEncrypted, encodeURIComponent(secret), Buffer.from(secret).toString('base64'), Buffer.from(secret).toString('base64url'), `Bearer ${secret}`, 'unreported-fixture-signature', ...extraBanned];
  for (const content of [Buffer.from(printed.join('')), ...await Promise.all(files.map(file => fs.readFile(path.join(out, file))))]) {
    assert(banned.every(value => !content.includes(value)), '发现不应出现在交付物中的内容');
  }
  assert.equal(attemptedGlobalFetch.length, 0);
  return files;
}

await test('缺省 dry-run：真实迁移与正文渲染，零解密、零网络、零设置写入', async () => {
  const out = path.join(runDir, 'dry');
  const fake = fakeService(() => assert.fail('dry-run 触发网络'));
  const before = await fingerprint(settings);
  const run = await runGrsaiRealCheck({ ...options, out }, fake.deps);
  assert.equal(run.exitCode, 0, run.result.error);
  assert.equal(run.result.status, 'dry-run');
  assert.equal(fake.requests.length, 0);
  assert.equal(fake.decryptions.length, 0);
  assert.equal(run.result.checks.submitCount, 0);
  assert.equal(run.result.checks.persistenceWrites, 0);
  assert.equal(run.result.checks.settingsUnchanged, true);
  assert.deepEqual(await fingerprint(settings), before);
  const request = JSON.parse(await fs.readFile(path.join(out, 'request.json'), 'utf8'));
  assert.equal(request.hostname, host);
  assert.equal(request.path, '/v1/api/generate');
  assert.equal(request.method, 'POST');
  assert.equal(request.body.model, model);
  assert.equal(request.body.aspectRatio, '16:9');
  assert.equal(request.body.imageSize, '4K');
  assert.equal(request.body.replyType, 'json');
  assert.equal(Object.hasOwn(request.body, 'images'), false);
  assert.deepEqual(request.headerNames, ['authorization', 'content-type']);
  assert.equal(request.migration.applied, true);
  assert.deepEqual(request.migration.before, { aspectRatio: '1:1', imageSize: '1K' });
  assert.match(request.migration.after.aspectRatio, /\{\{aspect\}\}/);
  assert.match(request.migration.after.imageSize, /\{\{resolution\}\}/);
  assert.deepEqual((await safeOutputs(out, fake.printed)).sort(), ['request.json', 'result.json']);
});

await test('3840×2160：单次 POST、真实 GET 轮询与下载、原图逐字节一致', async () => {
  const file = await variant('async', raw => Object.assign(raw.customProtocols[0], {
    taskIdPath: 'task_id',
    poll: { url: '{{baseUrl}}/tasks/{{taskId}}', method: 'GET', headers: auth, intervalMs: 1000, statusPath: 'status', doneValue: 'done' },
  }));
  const out = path.join(runDir, '4k');
  const original = png(3840, 2160);
  const fake = fakeService(record => {
    if (record.method === 'POST') return Response.json({ task_id: 'fixture-job-42' }, { status: 202 });
    if (record.url.hostname === host) return resultReply({ status: 'done' });
    assert.equal(record.url.hostname, resultHost);
    assert.equal(record.headers.has('authorization'), false);
    return new Response(original, { headers: { 'Content-Type': 'application/octet-stream' } });
  });
  const before = await fingerprint(file);
  const run = await runGrsaiRealCheck({ settings: file, providerId: provider.id, out, ...paid }, fake.deps);
  assert.equal(run.exitCode, 0, run.result.error);
  assert.deepEqual(fake.requests.map(record => record.method), ['POST', 'GET', 'GET']);
  assert.equal(fake.requests[0].redirect, 'manual');
  assert(fake.requests[0].headers.get('authorization') === `Bearer ${secret}`);
  assert.equal(JSON.parse(fake.requests[0].body).imageSize, '4K');
  assert.deepEqual(fake.decryptions, [encrypted]);
  assert.equal(run.result.httpStatus, 202);
  assert.equal(run.result.taskId, 'fixture-job-42');
  assert.equal(run.result.resultHost, resultHost);
  assert(Object.values(run.result.timing).every(value => Number.isFinite(value) && value >= 0));
  assert.equal(run.result.image.width, 3840);
  assert.equal(run.result.image.height, 2160);
  assert.equal(run.result.image.mime, 'image/png');
  assert.equal(run.result.image.aspectDeviation, 0);
  assert.equal(run.result.verdict.meets4K, true);
  assert.equal(run.result.verdict.notice, null);
  assert.equal(run.result.checks.submitCount, 1);
  assert.equal(run.result.checks.persistenceWrites, 0);
  assert.equal(run.result.checks.settingsUnchanged, true);
  assert.deepEqual(await fingerprint(file), before);
  assert.deepEqual(await fs.readFile(path.join(out, 'original.png')), original);
  const preview = await fs.readFile(path.join(out, 'preview.png'));
  assert.equal(preview.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.equal(preview.readUInt32BE(16), 1600);
  assert.equal(preview.readUInt32BE(20), 900);
  await safeOutputs(out, fake.printed);
});

await test('1376×768：软件同一条低档位提示，照存原图、不补跑', async () => {
  const out = path.join(runDir, 'undersized');
  const original = png(1376, 768);
  const fake = fakeService(record => record.method === 'POST' ? resultReply() : new Response(original));
  const run = await runGrsaiRealCheck({ ...options, out, ...paid }, fake.deps);
  assert.equal(run.exitCode, 2, run.result.error);
  assert.equal(run.result.status, 'spec-mismatch');
  assert.equal(run.result.verdict.meets4K, false);
  assert.match(run.result.verdict.notice, /1376×768.*长边不足 3840 像素.*已保留原图/);
  assert.equal(run.result.checks.submitCount, 1);
  assert.deepEqual(fake.requests.map(record => record.method), ['POST', 'GET']);
  assert.deepEqual(await fs.readFile(path.join(out, 'original.png')), original);
  await safeOutputs(out, fake.printed);
});

await test('5xx：非零退出，不重试，不转录响应中的密钥', async () => {
  const out = path.join(runDir, '5xx');
  const fake = fakeService(() => new Response(`upstream ${secret} ${encodeURIComponent(secret)}`, { status: 503 }));
  const run = await runGrsaiRealCheck({ ...options, out, ...paid }, fake.deps);
  assert.equal(run.exitCode, 1);
  assert.equal(run.result.httpStatus, 503);
  assert.match(run.result.error, /503/);
  assert.equal(run.result.checks.submitCount, 1);
  assert.equal(run.result.checks.settingsUnchanged, true);
  assert.equal(fake.requests.length, 1);
  assert.deepEqual((await safeOutputs(out, fake.printed)).sort(), ['request.json', 'result.json']);
});

await test('响应中的编码凭据不作任务号；原始文件包含凭据时不写图', async () => {
  const replyOut = path.join(runDir, 'echo-json');
  const good = png(3840, 2160);
  const echo = fakeService(record => record.method === 'POST' ? resultReply({ task_id: Buffer.from(secret).toString('base64url') }) : new Response(good));
  const accepted = await runGrsaiRealCheck({ ...options, out: replyOut, ...paid }, echo.deps);
  assert.equal(accepted.exitCode, 0, accepted.result.error);
  assert.equal(accepted.result.taskId, null);
  await safeOutputs(replyOut, echo.printed);
  const imageOut = path.join(runDir, 'echo-png');
  const raw = png(1376, 768, encodeURIComponent(secret));
  const rejected = fakeService(record => record.method === 'POST' ? resultReply() : new Response(raw));
  const run = await runGrsaiRealCheck({ ...options, out: imageOut, ...paid }, rejected.deps);
  assert.equal(run.exitCode, 1);
  assert.match(run.result.error, /凭据/);
  assert.deepEqual((await safeOutputs(imageOut, rejected.printed)).sort(), ['request.json', 'result.json']);
});

await test('轮询的静态鉴权值在写请求证据前已列入防泄漏检查', async () => {
  const pollCredential = 'fixture-subscription-+/credential';
  const encodedPollCredential = Buffer.from(pollCredential).toString('base64url');
  const file = await variant('poll-credential', raw => {
    const protocol = raw.customProtocols[0];
    protocol.submit.body = protocol.submit.body.replace(/}$/, `,"note":"${encodedPollCredential}"}`);
    protocol.taskIdPath = 'task_id';
    protocol.poll = { url: '{{baseUrl}}/tasks/{{taskId}}', method: 'GET', headers: { ...auth, 'X-Subscription': pollCredential }, intervalMs: 1000, statusPath: 'status', doneValue: 'done' };
  });
  const fake = fakeService(() => assert.fail('泄漏保护未在提交前触发'));
  const out = path.join(runDir, 'poll-credential');
  const run = await runGrsaiRealCheck({ ...options, settings: file, out, ...paid }, fake.deps);
  assert.equal(run.exitCode, 1);
  assert.match(run.result.error, /凭据/);
  assert.equal(fake.requests.length, 0);
  assert.deepEqual(await safeOutputs(out, fake.printed, [pollCredential, encodedPollCredential]), ['result.json']);
});

await test('第二次 POST 在实际 fetch 前被拦截；不跟随提交重定向', async () => {
  const file = await variant('post-poll', raw => Object.assign(raw.customProtocols[0], {
    taskIdPath: 'task_id',
    poll: { url: '{{baseUrl}}/v1/api/generate', method: 'POST', headers: auth, body: '{"task_id":"{{taskId}}"}', intervalMs: 1000, statusPath: 'status', doneValue: 'done' },
  }));
  const second = fakeService(() => Response.json({ task_id: 'fixture-job-42' }));
  const out = path.join(runDir, 'second');
  const run = await runGrsaiRealCheck({ ...options, settings: file, out, ...paid }, second.deps);
  assert.equal(run.exitCode, 1);
  assert.equal(run.result.checks.submitCount, 1);
  assert.equal(run.result.checks.blockedSecondSubmit, true);
  assert.match(run.result.error, /blocked-second-submit/);
  assert.equal(second.requests.length, 1);
  await safeOutputs(out, second.printed);
  const redirect = fakeService(() => new Response(null, { status: 307, headers: { Location: `https://${host}/v1/api/generate` } }));
  const redirectOut = path.join(runDir, 'redirect');
  const redirected = await runGrsaiRealCheck({ ...options, out: redirectOut, ...paid }, redirect.deps);
  assert.equal(redirected.exitCode, 1);
  assert.equal(redirected.result.httpStatus, 307);
  assert.equal(redirect.requests.length, 1);
  assert.equal(redirect.requests[0].redirect, 'manual');
  await safeOutputs(redirectOut, redirect.printed);
});

await test('拒绝非 Grsai、错盘、未成对发送确认、非 Banana，均不解密或发请求', async () => {
  const file = await variant('wrong-host', raw => { raw.models.providers[0].baseUrl = 'https://not-grsai.example.invalid'; });
  const inputs = [
    [{ ...paid, settings: file }, /Grsai/],
    [{ ...paid, out: 'C:/must-not-write' }, /G 盘/],
    [{ send: true }, /--confirm-paid-once/],
    [{ confirmPaidOnce: true }, /--send/],
    [{ ...paid, model: 'gpt-image-fixture' }, /Banana/],
  ];
  for (const [index, [overrides, pattern]] of inputs.entries()) {
    const fake = fakeService(() => assert.fail('拒绝路径发出请求'));
    const run = await runGrsaiRealCheck({ ...options, out: path.join(runDir, `reject-${index}`), ...overrides }, fake.deps);
    assert.equal(run.exitCode, 1);
    assert.match(run.result.error, pattern);
    assert.equal(fake.requests.length, 0);
    assert.equal(fake.decryptions.length, 0);
  }
});
