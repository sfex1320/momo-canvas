import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
const project = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../package.json', import.meta.url));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const qa = globalThis.__coreQA = { calls: [], invokes: [], fail: '', startFail: '', envFail: false, env: { fake_ip: false, system_proxy: { enabled: false }, proxy_apps: [] }, saved: '', imported: '', dpapiFail: false, toasts: [] };
globalThis.document = { documentElement: { setAttribute() {}, classList: { toggle() {} } } };
const built = await build({
  stdin: { contents: `export * from './src/core/proxyCore.ts';export * from './src/core/services/http.ts';export * from './src/core/stores/settingsStore.ts';export * from './src/modules/settings/cfgIO.ts';export * from './src/core/stores/logStore.ts';export * from './src/core/cfgCrypto.ts';export {setTauri} from './src/core/utils';`, resolveDir: project },
  bundle: true, platform: 'node', format: 'cjs', write: false,
  plugins: [{ name: '离线代理测试', setup(b) {
    b.onLoad({ filter: /[\\/]settingsStore\.ts$/ }, async a => ({ loader: 'ts', contents: await readFile(a.path, 'utf8') + '\nexport { encryptKeysForDisk, decryptKeysFromDisk };' }));
    b.onResolve({ filter: /(^|\/)(utils|persist|cursorTheme|localGgufStore|localAsrStore|uiStore)(\.ts)?$|^@tauri-apps\// }, a => ({ path: a.path.split('/').at(-1).replace(/\.ts$/, ''), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ loader: 'js', contents: ({
      utils: 'let n=0;export let isTauri=true;export const setTauri=v=>isTauri=v;export const errMsg=e=>e?.message??String(e);export const uid=()=>"node-"+(++n);',
      persist: 'export const loadJSON=async()=>null,saveJSON=async()=>{};',
      cursorTheme: 'export const normalizeCursorStyle=v=>v??"system",applyCursorStyle=()=>{};',
      localGgufStore: 'export const useLocalGguf={getState:()=>({models:[],init:async()=>{}})};',
      localAsrStore: 'export const useLocalAsr={getState:()=>({loaded:true,status:{models:[]},init:async()=>{}})};',
      uiStore: 'export const toast=(...a)=>globalThis.__coreQA.toasts.push(a);',
      core: `export const invoke=async(cmd,args)=>{const q=globalThis.__coreQA;q.invokes.push([cmd,args]);if(cmd==='proxy_env_detect'){if(q.envFail)throw Error('环境检测失败');return structuredClone(q.env);}if(cmd==='proxy_core_start'){if(q.startFail)throw Error(q.startFail);return {port:18923,username:'momo',password:'loopback-test-password-24'};}if(cmd==='proxy_core_status')return {running:false,binary_found:true};if(cmd==='dpapi_encrypt')return 'encrypted-'+args.s;if(cmd==='dpapi_decrypt'){if(q.dpapiFail)throw Error('无法解密');return args.s.replace(/^encrypted-/,'');}return null;};`,
      'plugin-http': `export const fetch=async(url,init)=>{const q=globalThis.__coreQA;q.calls.push({url,init});if(q.fail)throw Error(q.fail);return new Response('',{status:200,headers:{'content-type':'text/plain'}});};`,
      'plugin-dialog': 'export const save=async()=>"test.json",open=async()=>"test.json";',
      'plugin-fs': 'export const writeTextFile=async(p,s)=>{globalThis.__coreQA.saved=s;};export const readTextFile=async()=>globalThis.__coreQA.imported;',
    })[a.path] ?? '' }));
  }}],
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const m = mod.exports;
assert.equal(typeof m.parseProxyCoreImport, 'function', '应提供节点导入解析');
const hy = { name: '假节点', type: 'hysteria2', server: 'test.example', port: 443, password: 'fake-node-password', skip_cert_verify: true, fingerprint: 'FA:KE' };
const vl = { name: '假备份', type: 'vless', server: 'backup.example', port: 443, uuid: 'fake-test-uuid-12345', tls: true, client_fingerprint: 'chrome', reality_opts: { public_key: 'fake-public', short_id: 'abcd' } };
for (const input of [hy, [hy, vl], { proxies: [hy, vl] }]) {
  const nodes = m.parseProxyCoreImport(JSON.stringify(input));
  assert.equal(nodes.length, Array.isArray(input) || input.proxies ? 2 : 1);
  assert.equal(JSON.parse(nodes[0].secret)['skip-cert-verify'], true);
}
const links = m.parseProxyCoreImport('hy2://fake-node-password@test.example:443?sni=test.local&insecure=1&pinSHA256=FAKE#主节点\nvless://fake-test-uuid-12345@backup.example:443?security=reality&sni=test.local&pbk=fake-public&sid=abcd&fp=chrome&flow=xtls-rprx-vision&type=tcp#备用');
assert.equal(links.length, 2);
assert.equal(links[0].name, '主节点');
assert.equal(JSON.parse(links[1].secret)['reality-opts']['public-key'], 'fake-public');
assert.equal(m.parseProxyCoreImport('hysteria2://p%40ss@[2001:db8::1]:443?sni=host#IPv6')[0].server, '2001:db8::1');
for (const input of [{ ...hy, fingerprint: undefined }, { ...hy, password: '' }, { ...hy, port: 0 }, { ...vl, tls: false, reality_opts: undefined }, { ...hy, type: 'ss' }]) {
  assert.throws(() => m.parseProxyCoreImport(JSON.stringify(input)), e => !e.message.includes(hy.password) && !e.message.includes(vl.uuid));
}
assert.throws(() => m.parseProxyCoreImport('hy2://secret-should-never-echo@:443'), e => !e.message.includes('secret-should-never-echo'));
const base = structuredClone(m.useSettings.getState().settings);
const nodes = m.parseProxyCoreImport(JSON.stringify([hy, vl]));
const set = mode => { m.invalidateProxyEnvironment();m.useSettings.setState({settings:{...structuredClone(base),network:{directAll:true,core:{mode,nodes,primaryId:nodes[1].id}},models:{...base.models,providers:[{id:'server',name:'服务器测试',apiKey:'',baseUrl:'https://api.example.com',models:{},route:{mode:'server'}}]}}}); };
set('off');
assert.equal((await m.serverRouteFor()).kind, 'system');
assert.equal(qa.invokes.filter(([c]) => c === 'proxy_core_start').length, 0);
for (const mode of ['off','on','auto']) {
  for (const [fake, system] of [[true,false],[false,true],[true,true],[false,false]]) {
    set(mode);qa.env.fake_ip=fake;qa.env.system_proxy.enabled=system;
    const count = qa.invokes.filter(([c])=>c==='proxy_core_start').length;
    const expected = mode==='off'||mode==='auto'&&(fake||system) ? 'system' : 'proxy';
    assert.equal((await m.serverRouteFor()).kind,expected);
    if(expected==='system')assert.equal(qa.invokes.filter(([c])=>c==='proxy_core_start').length,count,'交给 Clash 时不启动内核');
  }
}
qa.env.proxy_apps=['Clash Verge.exe'];qa.env.fake_ip=false;qa.env.system_proxy.enabled=false;
set('auto');assert.equal((await m.serverRouteFor()).kind,'proxy','仅发现进程不代表已接管');
qa.env.proxy_apps=[];
qa.env.fake_ip=false;qa.env.system_proxy.enabled=false;
set('auto');
const detected = () => qa.invokes.filter(([c])=>c==='proxy_env_detect').length;
let count = detected();
await Promise.all([m.detectProxyEnvironment(),m.detectProxyEnvironment()]);
assert.equal(detected(),count+1,'并发检测只调用一次');
await m.detectProxyEnvironment();assert.equal(detected(),count+1,'30 秒缓存');
const now=Date.now;Date.now=()=>now()+30_001;
try { await m.detectProxyEnvironment();assert.equal(detected(),count+2,'缓存过期重检'); } finally { Date.now=now; }
m.invalidateProxyEnvironment();await m.detectProxyEnvironment();assert.equal(detected(),count+3,'焦点失效后重检');
m.invalidateProxyEnvironment();qa.envFail=true;count=qa.calls.length;
await assert.rejects(m.xfetch('https://api.example.com/test',undefined,{providerId:'server'}),/不会自动改为直连/);
assert.equal(qa.calls.length,count);qa.envFail=false;
set('on');
const aborted=new AbortController();aborted.abort();count=qa.invokes.length;
await assert.rejects(m.xfetch('https://api.example.com/test',{signal:aborted.signal},{providerId:'server'}),e=>e.name==='AbortError');
assert.equal(qa.invokes.length,count,'已取消的请求不启动内核');
await m.xfetch('https://api.example.com/v1/test',undefined,{providerId:'server'});
assert.deepEqual(qa.calls.at(-1).init.proxy,{all:{url:'http://127.0.0.1:18923',basicAuth:{username:'momo',password:'loopback-test-password-24'}}});
assert.equal(m.resolveRoute('http://127.0.0.1:80',{providerId:'server'}).kind,'private-direct');
qa.fail='loopback-test-password-24 fake-node-password fake-test-uuid-12345';
await assert.rejects(m.xfetch('https://api.example.com/test',undefined,{providerId:'server'}),e=>/不会自动改为直连或换服务商/.test(e.message)&&!e.message.includes('loopback-test-password-24')&&!e.message.includes(hy.password)&&!e.message.includes(vl.uuid));
qa.fail='';qa.startFail='启动失败';const calls=qa.calls.length;
await assert.rejects(m.xfetch('https://api.example.com/test',undefined,{providerId:'server'}),/启动失败.*不会自动改为直连/);assert.equal(qa.calls.length,calls);
assert.match(m.useProxyCore.getState().lastError,/启动失败/);
qa.startFail=hy.password+' '+vl.uuid;
await assert.rejects(m.serverRouteFor(),e=>!e.message.includes(hy.password)&&!e.message.includes(vl.uuid));
assert.ok(!m.useProxyCore.getState().lastError.includes(vl.uuid));
qa.startFail='';set('on');m.useSettings.getState().settings.network.core.nodes=[];
await assert.rejects(m.serverRouteFor(),/还没有服务器节点/);
set('auto');m.useSettings.getState().settings.network.core.nodes=[];qa.env.fake_ip=true;
assert.equal((await m.serverRouteFor()).kind,'system','Clash 接管时不要求内置节点');qa.env.fake_ip=false;
m.setTauri(false);set('on');await assert.rejects(m.serverRouteFor(),/浏览器预览无法使用内置代理/);
set('auto');await assert.rejects(m.serverRouteFor(),/浏览器预览无法使用内置代理/);
set('off');assert.equal((await m.serverRouteFor()).kind,'system');m.setTauri(true);
qa.startFail='';set('off');
await m.xfetch('https://api.example.com/test',undefined,{providerId:'server'});
assert.equal(qa.calls.at(-1).init.proxy,undefined,'关闭内核时 server 请求跟随系统，与全局直连无关');
set('on');await new Promise(r=>setTimeout(r,0));
assert.equal(m.redactSecrets(hy.password+' '+vl.uuid),'*** ***');
const disk=await m.encryptKeysForDisk(m.useSettings.getState().settings);
assert.ok(disk.network.core.nodes.every(n=>n.secret.startsWith('dpapi:')));
const loaded=await m.decryptKeysFromDisk(disk);assert.deepEqual(loaded.network.core.nodes,nodes);
qa.dpapiFail=true;await m.decryptKeysFromDisk(disk);assert.equal(qa.toasts.at(-1)[1],'err');qa.dpapiFail=false;
await m.exportCfg(true);const exported=JSON.parse(qa.saved);assert.ok(exported.network.core.nodes.every(n=>n.secret===''));
qa.imported=qa.saved;await m.importCfg();assert.deepEqual(m.useSettings.getState().settings.network.core.nodes,nodes);
qa.saved='';await m.exportCfg(false);
const shared=JSON.parse(await m.decryptCfg(JSON.parse(qa.saved)));
assert.ok(shared.network.core.nodes.every(n=>n.secret===''),'加密分享包也去除内置节点凭据');
qa.imported=qa.saved;await m.importCfg();assert.deepEqual(m.useSettings.getState().settings.network.core.nodes,nodes);
const jsonLog=JSON.stringify(m.useRunLog.getState().entries);
for(const secret of ['loopback-test-password-24',hy.password,vl.uuid])assert.ok(!jsonLog.includes(secret));
// 设置入口保留标准组件，节点文本与凭据分开，连通测试只能经过明确的内核测试出口。
const ui=await readFile(new URL('../src/modules/settings/tabs/SplitTabs.tsx',import.meta.url),'utf8');
assert.match(ui,/<ServerCoreCard\s*\/>/);assert.match(ui,/<SetCollapse title="高级"/);
assert.match(ui,/coreTest: id, timeoutMs: 8000/);assert.match(ui,/method: "GET"/);
assert.ok(!/desc=\{[^}]*\.secret/.test(ui));
m.useSettings.getState().importSettings({...base,network:{directAll:false}});
assert.deepEqual(m.useSettings.getState().settings.network.core,{mode:'auto',nodes:[]});
assert.equal(m.resolveRoute('https://unrelated.example').kind,'system');
assert.ok(!JSON.stringify(m.useRunLog.getState().entries).includes('loopback-test-password-24'));
assert.ok(!JSON.stringify(m.useRunLog.getState().entries).includes(hy.password));
console.log('内置代理离线回归通过：导入、安全校验、路由、认证、脱敏、兼容与密钥存储');
