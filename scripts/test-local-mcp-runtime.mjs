// 真实 IPC 工作者配隔离壳，验证领取过期和服务端拒收时不会继续提交任务。
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const dir = await mkdtemp(join(tmpdir(), 'momo-mcp-runtime-'));
const q = { enabled: true, batches: [], handled: [], accepted: true, cancelled: 0, stopped: 0,
  info: { port: 39881, url: 'http://127.0.0.1:39881/mcp', token: 'test-token', toolCount: 6, workerReady: true } };
q.invoke = async (cmd) => {
  if (cmd === 'mcp_local_stop') { q.stopped++; return true; }
  if (cmd === 'mcp_local_start' || cmd === 'mcp_local_status') return q.info;
  if (cmd === 'mcp_local_poll') return q.batches.shift() ?? [];
  if (cmd === 'mcp_local_complete') return q.accepted;
};
globalThis.__mcpRuntimeQa = q;
const mocks = {
  '@tauri-apps/api/core': 'export const invoke=(...a)=>globalThis.__mcpRuntimeQa.invoke(...a);',
  '../utils': 'export const isTauri=true;',
  '../stores/settingsStore': 'export const useSettings={getState:()=>({settings:{mcp:{localServer:{enabled:globalThis.__mcpRuntimeQa.enabled,port:39881}}}}),subscribe:()=>()=>{}};',
  '../errorText': 'export const compactError=e=>String(e);',
  './tools': 'export const LOCAL_MCP_TOOLS=[];export const handleLocalMcpTool=async(name)=>{globalThis.__mcpRuntimeQa.handled.push(name);return {content:[{type:"text",text:"ok"}]};};',
  './tasks': 'export const cancelAllLocalTasks=()=>globalThis.__mcpRuntimeQa.cancelled++;',
};
const waitUntil = async (fn) => { const deadline=Date.now()+2000; while(!fn()) { assert.ok(Date.now()<deadline,'等待运行态超时'); await new Promise(r=>setTimeout(r,10)); } };
try {
  const built = await build({entryPoints:[resolve('src/core/localMcp/runtime.ts')],bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'隔离IPC',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
  const file=join(dir,'runtime.cjs');await writeFile(file,built.outputFiles[0].contents);const m=require(file);
  const call=(id,name,expiresAt=Date.now()+5000)=>({id,name,arguments:{},expiresAt});
  q.batches=[[call('1','momo_submit_task',Date.now()-1)]];
  await m.refreshLocalMcp(); await waitUntil(()=>m.useLocalMcpRuntime.getState().state==='error');
  assert.deepEqual(q.handled,[],'领取后的过期提交不得执行');
  const priorCancelled=q.cancelled; q.accepted=false;
  q.batches=[[call('2','momo_workspace'),call('3','momo_submit_task')]];
  await m.refreshLocalMcp(); await waitUntil(()=>m.useLocalMcpRuntime.getState().state==='error');
  assert.deepEqual(q.handled,['momo_workspace'],'拒收后不得继续领取批次中的下一笔提交');
  assert.ok(q.cancelled>priorCancelled,'拒收必须取消本轮待审/执行任务');
  q.accepted=true; q.info.workerReady=false; q.batches=[[]];
  await m.refreshLocalMcp(); await waitUntil(()=>m.useLocalMcpRuntime.getState().state==='error');
  assert.ok(m.useLocalMcpRuntime.getState().error.includes('心跳'),'失效执行器不能显示已就绪');
  q.info.workerReady=true; q.batches=[[call('4','momo_workspace')]];
  await m.refreshLocalMcp(); await waitUntil(()=>m.useLocalMcpRuntime.getState().state==='running');
  assert.deepEqual(q.handled,['momo_workspace','momo_workspace']);
  const configs=m.localMcpConfigs(q.info);
  assert.equal(JSON.parse(configs.zcode).mcpServers.momo.headers.Authorization,'Bearer test-token');
  assert.ok(configs.codex.includes('\nurl = '));assert.ok(!configs.codex.includes('\\n'));
  const instruction=m.localMcpSetupPrompt(q.info);
  for(const text of ['enhanceLocal','vectorize','videoEnhance','视频放大需本机 ComfyUI/SeedVR2','付费方式需在 MOMO 内手动运行','momo_workspace'])assert.ok(instruction.includes(text),`连接指令缺少 ${text}`);
  const engines = /放大支持 ([^（]+)（/u.exec(instruction);
  assert.ok(engines, '连接指令须明确列出图片放大方式');
  assert.deepEqual(engines[1].split('、'), ['local', 'vosr', 'vector', 'hybrid'], '列出当前免费图片方式，保留实验分区方式');
  assert.ok(!/\bseedvr\b/iu.test(instruction.replace('ComfyUI/SeedVR2', '')), '图片方式不可宣传已下架的 seedvr');
  q.enabled=false;await m.refreshLocalMcp();assert.equal(m.useLocalMcpRuntime.getState().state,'off');
  console.log('通过：真实MCP工作者的过期调用拒绝、complete=false停止批次/取消任务、正常往返、配置换行和关闭清理。');
} finally {await rm(dir,{recursive:true,force:true});delete globalThis.__mcpRuntimeQa;}
