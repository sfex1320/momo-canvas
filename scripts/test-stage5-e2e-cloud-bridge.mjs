import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const nativeFetch = globalThis.fetch;
const cache = join(root, 'work/build-cache');
await mkdir(cache, { recursive: true });
const tmp = await mkdtemp(join(cache, 'stage5-e2e-'));
const env = { ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp };
const dataDir = join(tmp, 'nas');
const children = [];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const password = randomBytes(24).toString('hex');
const upstreamKey = 'sk-stage5-' + randomBytes(16).toString('hex');
const privateTerms = ['内部测试渠道', '内部测试型号', 'hidden-relay.invalid', upstreamKey, 'violent policy'];
let upstreamCalls = 0;

function launch(command, args, settings = {}) {
  const child = spawn(command, args, { cwd: root, windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'], ...settings });
  let output = '';
  for (const pipe of [child.stdout, child.stderr]) {
    pipe.setEncoding('utf8');
    pipe.on('data', chunk => { output = (output + chunk).slice(-8000); });
  }
  const run = { child, output: () => output, closed: new Promise(resolve => child.once('close', resolve)) };
  child.on('error', err => { output += err.message; });
  children.push(run);
  return run;
}

async function waitFor(run, check) {
  const deadline = Date.now() + 30000;
  do {
    if (run.child.exitCode !== null || run.child.signalCode) break;
    const value = await check();
    if (value) return value;
    await delay(80);
  } while (Date.now() < deadline);
  throw Error('测试服务启动失败 ' + run.output().replace(/配对码 \d{6}/g, '配对码已隐藏'));
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

async function freePort() {
  const server = createServer();
  const port = await listen(server);
  await new Promise(done => server.close(done));
  return port;
}

async function bridgeBinary() {
  const crate = join(root, 'apps/local-bridge');
  let target = join(crate, 'target');
  const name = process.platform === 'win32' ? 'momo-local-bridge.exe' : 'momo-local-bridge';
  if (existsSync(join(target, 'debug', name))) return join(target, 'debug', name);
  // 工作树可能挂接了只读公共 target，构建产物必须落在本工作树。
  if (existsSync(target) && relative(root, await realpath(target)).startsWith('..')) target = join(cache, 'stage5-bridge-target');
  const args = ['build', '--locked', '--target-dir', target];
  for (const key of ['TEMP', 'TMP', 'TMPDIR']) args.push('--config', 'env.' + key + '.value=' + JSON.stringify(tmp.replaceAll('\\', '/')));
  const cargo = launch('cargo', args, { cwd: crate, env: { ...env, CARGO_TARGET_DIR: target } });
  assert.equal(await cargo.closed, 0, '本机引擎构建失败 ' + cargo.output());
  return join(target, 'debug', name);
}

function checkPublic(value) {
  const text = JSON.stringify(value);
  for (const term of privateTerms) assert.ok(!text.includes(term), '普通成员响应泄露内部渠道信息');
}

const upstream = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  upstreamCalls++;
  const body = JSON.parse(Buffer.concat(chunks).toString());
  if (req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer ' + upstreamKey || body.model !== '内部测试型号') {
    res.writeHead(400); res.end('请求字段错误'); return;
  }
  res.writeHead(400, { 'content-type': 'text/plain', 'x-upstream': 'hidden-relay.invalid' });
  res.end(privateTerms.join(' '));
});

const failures = [];
async function step(label, fn) {
  try { await fn(); console.log('通过 ' + label); }
  catch (error) { failures.push(error); console.error('失败 ' + label, error.message); }
}

try {
  const upstreamUrl = 'http://127.0.0.1:' + await listen(upstream) + '/v1';
  privateTerms.push(new URL(upstreamUrl).host);
  const nasPort = await freePort();
  const nas = 'http://127.0.0.1:' + nasPort;
  const server = launch(process.execPath, ['apps/nas-server/server.mjs'], {
    env: { ...env, PORT: String(nasPort), MOMO_DATA_DIR: dataDir, MOMO_ADMIN_USER: 'admin',
      MOMO_ADMIN_PASS: password, MOMO_MASTER_KEY: randomBytes(32).toString('hex'), MOMO_SECURE_COOKIES: '0' },
  });
  await waitFor(server, () => nativeFetch(nas + '/api/health').then(r => r.ok, () => false));
  const bridgePort = await freePort();
  const records = [], memory = new Map();
  let cookie = '';
  globalThis.window = { location: new URL(nas) };
  globalThis.location = window.location;
  globalThis.localStorage = { getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) };
  // Node 没有浏览器的 Cookie 容器和 Origin；只适配这些环境差异和独立测试端口。
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input, nas), headers = new Headers(init.headers);
    const bridge = url.origin === 'http://127.0.0.1:14310';
    if (bridge) {
      assert.equal(init.credentials, 'omit');
      url.port = String(bridgePort);
    } else {
      assert.equal(url.origin, nas);
      assert.equal(init.credentials, 'include');
      if (cookie) headers.set('cookie', cookie);
    }
    headers.set('origin', nas);
    const signal = AbortSignal.timeout(60000);
    const response = await nativeFetch(url, { ...init, headers, signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal });
    if (!bridge && response.headers.has('set-cookie')) cookie = response.headers.getSetCookie()[0].split(';')[0];
    records.push({ path: url.pathname, status: response.status });
    return response;
  };
  const compiled = await build({ entryPoints: [join(root, 'src/platform/index.ts')], platform: 'node', format: 'cjs',
    bundle: true, write: false, define: { 'import.meta.env': JSON.stringify({ VITE_APP_MODE: 'web', VITE_CLOUD_API_BASE_URL: nas }) } });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', compiled.outputFiles[0].text)(module, module.exports, require);
  const api = module.exports, session = api.useCloudSession.getState;
  async function call(path, { method = 'GET', body, token, member = false, status = 200 } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    if (member) headers.cookie = cookie;
    const res = await nativeFetch(nas + path, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    assert.equal(res.status, status, method + ' ' + path);
    return res.json();
  }
  let admin, team, user, assetPath, bridgeCode;
  const bytes = randomBytes(512 * 1024 + 93);
  await step('1 管理员建立渠道、虚拟模型及成员团队', async () => {
    admin = (await call('/api/auth/login', { method: 'POST', body: { username: 'admin', password } })).token;
    const create = (name, body, status = 201) => call('/api/admin/' + name, { method: 'POST', body, token: admin, status });
    const provider = await create('providers', { name: '内部测试渠道', baseUrl: upstreamUrl, apiKey: upstreamKey, protocol: 'openai' });
    team = await create('teams', { name: '集成测试组', sharedQuotaLimit: 4, sharedQuotaEnabled: true });
    await create('models', { aliasId: 'studio', displayName: '工作室对话', providerId: provider.id,
      upstreamModel: '内部测试型号', category: 'chat', unitCost: 2, visibleScope: 'teams', visibleIds: [team.id] });
    user = await create('users', { username: 'member', password, personalQuotaLimit: 2 });
    await create('teams/' + team.id + '/members', { userId: user.id }, 200);
  });
  await step('2 成员登录、脱敏目录与个人模型', async () => {
    await session().login('member', password);
    assert.equal(session().user.id, user.id);
    assert.equal(session().user.personalQuotaLimit, 2);
    assert.equal(session().teams[0].id, team.id);
    checkPublic(await call('/api/models/catalog', { member: true }));
    const models = session().managedModels;
    checkPublic(models);
    assert.deepEqual(models.map(m => [m.id, m.category, m.displayName]), [['managed::studio', 'chat', '工作室对话']]);
    await session().saveUserProvider({ name: '个人通道', protocol: 'openai', baseUrl: 'https://byok.example/v1',
      apiKey: 'sk-personal-fixture', upstreamModel: 'my-chat', category: 'chat', displayName: '个人对话' });
    assert.equal(session().userProviders.length, 1);
    assert.equal(session().userProviders[0].displayName, '个人对话');
    assert.ok(!JSON.stringify(session().userProviders).includes('sk-personal-fixture'));
  });
  await step('3 上游安全审核与 NAS 额度拒绝', async () => {
    const invoke = () => api.invokeCloudModel('managed::studio', { prompt: '模拟审核' });
    const errors = [];
    for (const [limit, reason] of [[2, /暴力.*违规/], [1, /额度不足/]]) {
      if (limit === 1) {
        await call('/api/admin/users/' + user.id, { method: 'PATCH', token: admin, body: { personalQuotaLimit: 1 } });
      }
      try {
        await assert.rejects(invoke, err => { checkPublic(err.message); assert.match(err.message, reason); return true; });
      } catch (err) { errors.push(err); }
    }
    if (errors.length) throw Error(errors.map(e => e.message).join('\n'));
    assert.equal(upstreamCalls, 1, '额度不足应在转发前拒绝');
  });
  await step('4 双空间读写、并发版本冲突与文件完整性', async () => {
    for (const space of ['user:' + user.id, 'team:' + team.id]) {
      session().switchSpace(space);
      assert.equal(await api.loadCloudJSON('board.json', 'main'), null);
      await api.saveCloudJSON('board.json', 'main', { space });
      assert.deepEqual(await api.loadCloudJSON('board.json', 'main'), { space });
      const path = '/api/workspace/' + encodeURIComponent(space) + '/store/board.json/main';
      await call(path, { method: 'PUT', member: true, body: { expectedRev: 1, value: '另一窗口' } });
      await assert.rejects(() => api.saveCloudJSON('board.json', 'main', '旧内容'), /冲突/);
      assert.deepEqual(records.at(-1), { path, status: 409 });
      assert.equal(await api.loadCloudJSON('board.json', 'main'), '另一窗口');
    }
    assetPath = await api.uploadCloudAsset(new Blob([bytes]), '测试.bin');
    assert.deepEqual(Buffer.from(await (await api.readCloudAsset(assetPath)).arrayBuffer()), bytes);
    const disk = join(dataDir, 'storage', digest('team:' + team.id));
    assert.deepEqual(await readFile(join(disk, digest(bytes))), bytes);
    for (const length of [40, 64]) {
      const content = '画布引用-' + length, hash = digest(content).slice(0, length);
      await api.putCloudBlob(hash, content);
      assert.equal(await api.getCloudBlob(hash), content);
      assert.equal(await readFile(join(disk, digest(content)), 'utf8'), content);
      await assert.rejects(() => api.putCloudBlob(hash, '错误内容'));
      assert.equal(records.at(-1).status, 422);
      assert.equal(await api.getCloudBlob(hash), content);
    }
  });
  await step('5 控制台配对码与本机环境探测', async () => {
    const exe = await bridgeBinary();
    const bridge = launch(exe, ['--port', String(bridgePort), '--allowed-origins', nas], {
      env: { ...env, APPDATA: join(tmp, 'appdata'), LOCALAPPDATA: join(tmp, 'localappdata') },
    });
    bridgeCode = await waitFor(bridge, () => /本机配对码 (\d{6})/.exec(bridge.output())?.[1]);
    assert.equal(await api.pingLocalBridge(), true);
    await api.pairLocalBridge(bridgeCode);
    const result = await api.invokeLocalBridge('runtime_env_detect', {});
    assert.equal(typeof result.gpu.available, 'boolean');
  });
  await step('6 NAS 签名直传、引擎 SSE 与回传文件逐字节校验', async () => {
    const space = api.requireCloudSpace(), events = [];
    const start = records.length;
    const result = await api.requestTransferAndRun(space, assetPath.split('/').at(-1), 'passthrough_verify', {},
      event => events.push({ type: event.event, ...JSON.parse(event.data) }));
    assert.ok(records.slice(start).some(r => r.path.endsWith('/transfer-tokens') && r.status === 201));
    assert.ok(records.slice(start).some(r => r.path === '/api/transfer/run' && r.status === 202));
    assert.ok(records.slice(start).some(r => r.path === '/api/events/' + result.taskId && r.status === 200));
    assert.deepEqual([...new Set(events.map(e => e.stage))], ['queued', 'download', 'process', 'upload', 'complete']);
    assert.equal(events.at(-1).type, 'complete');
    assert.equal(events.at(-1).assetId, result.assetId);
    assert.equal(events.at(-1).bytes, bytes.length);
    // NAS 以内容寻址；逐字节相同的回传结果与输入具有相同的完整摘要。
    assert.equal(result.assetId, digest(bytes));
    const receipt = '/api/workspace/' + encodeURIComponent(space) + '/assets/' + result.assetId;
    assert.deepEqual(Buffer.from(await (await api.readCloudAsset(receipt)).arrayBuffer()), bytes);
  });
  if (failures.length) process.exitCode = 1;
} finally {
  globalThis.fetch = nativeFetch;
  for (const { child } of children) if (child.exitCode === null && !child.signalCode) child.kill();
  await Promise.all(children.map(child => child.closed));
  await new Promise(done => { upstream.close(done); upstream.closeAllConnections(); });
  await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
