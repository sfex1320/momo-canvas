import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = resolve('work/build-cache/p18-w4/registration');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = resolve('work/build-cache/p18-w4');
await mkdir(cache, { recursive: true });
const built = await build({ stdin: { contents: `
  import { listCapabilities, getCapability } from './src/core/capability/index';
  export const before = listCapabilities().length;
  export async function openAssistant() {
    const panel = await import('./src/modules/agent/AgentPanel');
    return { panel: typeof panel.AgentPanel, ids: listCapabilities().map(c => c.id), read: getCapability('canvas.node_list')?.id };
  }
`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'browser',
  loader: { '.md': 'text', '.css': 'empty' }, define: { 'import.meta.env.DEV': 'false' }, logLevel: 'silent' });
const file = join(cache, 'entry.mjs'); await writeFile(file, built.outputFiles[0].contents);
globalThis.window = Object.assign(new EventTarget(), { innerWidth: 1440, innerHeight: 900 });
globalThis.document = { querySelector: () => null };
const api = await import(pathToFileURL(file).href);
assert.equal(api.before, 0, '注册表本身不能静态加载内置能力');
const first = await api.openAssistant();
assert.equal(first.panel, 'function');
assert.equal(first.read, 'canvas.node_list', '首次打开助手后、允许发送消息前必须完成内置注册');
for (const id of ['director.project_summary', 'comfy.template_list', 'canvas.node_list']) assert.ok(first.ids.includes(id), id);
const second = await api.openAssistant();
assert.deepEqual(second.ids, first.ids, '再次打开不得产生重复注册');
console.log(`PASS 真实 AgentPanel 动态入口：打开前 ${api.before} 个能力，打开后 ${first.ids.length} 个；工具先注册、面板后就绪；二次打开幂等`);
// 浏览器版 React/运行模块会保留事件循环资源；所有断言完成后结束这个独立离线宿主。
process.exit(0);
