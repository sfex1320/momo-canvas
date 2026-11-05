import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
const project = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../package.json', import.meta.url));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const qa = { calls: [], logs: [], fail: null, wait: false, invokes: [], media: [], saved: '', imported: '' };
globalThis.__routingQA = qa;
globalThis.document = { documentElement: { setAttribute() {}, classList: { toggle() {} } } };
const built = await build({
  stdin: { contents: `export * from './src/core/services/http.ts';export * from './src/core/stores/settingsStore.ts';export * from './src/modules/settings/cfgIO.ts';`, resolveDir: project },
  bundle: true, platform: 'node', format: 'cjs', write: false,
  plugins: [{ name: '隔离网络与持久化', setup(b) {
    b.onResolve({ filter: /(^|\/)(utils|persist|cursorTheme|localGgufStore|localAsrStore|uiStore|logStore)(\.ts)?$|^@tauri-apps\// }, a => ({ path: a.path.split('/').at(-1).replace(/\.ts$/, ''), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ loader: 'js', contents: ({
      utils: 'export let isTauri=true;export const setTauri=v=>isTauri=v;export const errMsg=e=>e?.message??String(e);export const uid=()=>"test";',
      persist: 'export const loadJSON=async()=>null;export const saveJSON=async()=>{};',
      cursorTheme: 'export const normalizeCursorStyle=v=>v??"system";export const applyCursorStyle=()=>{};',
      localGgufStore: 'export const useLocalGguf={getState:()=>({models:[],init:async()=>{}})};',
      localAsrStore: 'export const useLocalAsr={getState:()=>({loaded:true,status:{models:[]},init:async()=>{}})};',
      uiStore: 'export const toast=()=>{};',
      logStore: 'export const registerSecretSource=()=>{};export const redactSecrets=s=>s;export const sanitizeBody=s=>s;export const shouldSkipLog=()=>false;export const useRunLog={getState:()=>({push:e=>globalThis.__routingQA.logs.push(e)})};',
      'plugin-http': 'export const fetch=async(url,init)=>{const q=globalThis.__routingQA;q.calls.push({url,init});init.signal?.throwIfAborted();if(q.wait)await new Promise((r,j)=>init.signal.addEventListener("abort",()=>j(init.signal.reason),{once:true}));if(q.fail)throw Error(q.fail);return new Response("",{status:200,headers:{"content-type":"text/plain"}});};',
      core: 'export const invoke=async(cmd,args)=>{const q=globalThis.__routingQA;q.invokes.push(cmd);if(cmd==="plugin:http|fetch"){q.media.push(args.clientConfig);return 1;}if(cmd==="plugin:http|fetch_send")return {status:204,statusText:"",url:"https://api.example.com",headers:[["x-test","中文"]],rid:2};return {enabled:false};};',
      'plugin-dialog': 'export const save=async()=>"settings.json";export const open=async()=>"settings.json";',
      'plugin-fs': 'export const writeTextFile=async(p,s)=>{globalThis.__routingQA.saved=s;};export const readTextFile=async()=>globalThis.__routingQA.imported;',
    })[a.path] ?? 'export const unused=()=>{};' }));
  } }],
});
const module = { exports: {} };
new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);
const { resolveRoute, xfetch, useSettings, exportCfg, importCfg } = module.exports;
qa.api = module.exports;
const base = structuredClone(useSettings.getState().settings);
const proxy = { id:'us', name:'美国服务器', url:'https://proxy.example:8443', username:'alice', password:'secret-pass' };
const provider = (id, route, host='api.example.com') => ({ id, name:id, baseUrl:`https://${host}/v1`, apiKey:'', models:{}, ...(route?{route}:{}) });
const reset = (providers=[], directAll=true, proxies=[proxy]) => {
  qa.calls=[];qa.logs=[];qa.fail=null;qa.wait=false;qa.invokes=[];qa.media=[];
  useSettings.setState({settings:{...structuredClone(base),models:{providers,defaults:{}},network:{directAll,proxies}}});
};
let pass=0, fail=0;
async function test(name, fn) { try { reset();await fn();pass++;console.log('通过：'+name); } catch(e) { fail++;console.error('失败：'+name+' — '+e.stack); } }
await test('旧配置与全局 directAll、显式直连和系统代理', async()=>{
  assert.equal(typeof resolveRoute,'function');
  for (const directAll of [true,false]) {
    reset([provider('one')],directAll);
    assert.equal(resolveRoute('https://api.example.com').kind,directAll?'direct':'system');
    await xfetch('https://api.example.com');
    assert.equal(!!qa.calls.at(-1).init.proxy,directAll);
  }
  for(const mode of ['direct','system']) {
    reset([provider('one',{mode})],mode==='system');
    assert.equal(resolveRoute('https://api.example.com').kind,mode);
    await xfetch('https://api.example.com');
    assert.equal(!!qa.calls.at(-1).init.proxy,mode==='direct');
  }
});
await test('指定节点 basicAuth、无用户名不发鉴权、日志记录出口',async()=>{
  reset([provider('one',{mode:'proxy',proxyId:'us'})]);
  await xfetch('https://api.example.com',undefined,{providerId:'one'});
  assert.deepEqual(qa.calls[0].init.proxy,{all:{url:proxy.url,basicAuth:{username:'alice',password:'secret-pass'}}});
  await new Promise(r=>setImmediate(r));
  assert.equal(qa.logs.at(-1).route,'转发:美国服务器');
  assert.ok(!JSON.stringify(qa.logs).includes('secret-pass'));
  reset([provider('one',{mode:'proxy',proxyId:'us'})],true,[{...proxy,username:''}]);
  await xfetch('https://api.example.com');
  assert.equal(qa.calls[0].init.proxy.all.basicAuth,undefined);
});
await test('节点不存在或地址非法直接拒绝，绝不发送',async()=>{
  for(const proxies of [[],[{...proxy,url:'socks5://proxy.example:1080'}]]) {
    reset([provider('one',{mode:'proxy',proxyId:'us'})],true,proxies);
    assert.match(resolveRoute('https://api.example.com').error,/不会自动改为直连/);
    await assert.rejects(xfetch('https://api.example.com'),/不会自动改为直连/);
    assert.equal(qa.calls.length,0);
  }
});
await test('本机、局域网与 IPv6 强制直连且移除 Origin',async()=>{
  reset([provider('one',{mode:'proxy',proxyId:'missing'})],false);
  for(const host of ['localhost','127.0.0.1','10.0.0.1','192.168.1.3','172.20.0.1','machine.local','[::1]','[fd00::1]']) {
    assert.equal(resolveRoute(`http://${host}:8080`,{providerId:'one'}).kind,'private-direct');
    await xfetch(`http://${host}:8080`,undefined,{providerId:'one'});
    assert.ok(qa.calls.at(-1).init.proxy.all.noProxy);
    assert.equal(qa.calls.at(-1).init.headers.get('Origin'),'');
  }
});
await test('主机匹配一致、冲突告警一次、显式服务商优先',()=>{
  reset([provider('one',{mode:'proxy',proxyId:'us'}),provider('two',{mode:'proxy',proxyId:'us'})]);
  assert.equal(resolveRoute('https://api.example.com/other').kind,'proxy');
  reset([provider('one',{mode:'direct'}),provider('two',{mode:'system'})]);
  const old=console.warn;let warnings=0;console.warn=()=>warnings++;
  try { assert.equal(resolveRoute('https://api.example.com').kind,'direct');resolveRoute('https://api.example.com/a');assert.equal(warnings,1); } finally { console.warn=old; }
  assert.equal(resolveRoute('https://different.example.com',{providerId:'two'}).kind,'system');
});
await test('错误及日志移除代理口令与 URL 内鉴权',async()=>{
  reset([provider('one',{mode:'proxy',proxyId:'us'})]);
  qa.fail='failed https://alice:secret-pass@proxy.example:8443 secret-pass';
  await assert.rejects(xfetch('https://api.example.com'),e=>/经转发节点「美国服务器」\(proxy.example:8443\) 请求失败/.test(e.message)&&!e.message.includes('secret-pass')&&!e.message.includes('alice'));
  assert.ok(!JSON.stringify(qa.logs).includes('secret-pass'));
  assert.equal(qa.calls.length,1,'失败不能尝试其他出口');
  assert.ok(!qa.invokes.includes('get_system_proxy'));
});
await test('只有系统代理失败才探测死代理，直连不探测',async()=>{
  for(const mode of ['direct','system']) {
    reset([provider('one',{mode})]);qa.fail='network failure';
    await assert.rejects(xfetch('https://api.example.com'),/network failure/);
    assert.equal(qa.invokes.includes('get_system_proxy'),mode==='system');
  }
});
await test('取消、超时与提交守卫保留拒绝发送语义',async()=>{
  reset([provider('one',{mode:'proxy',proxyId:'us'})]);
  const guardError=Error('提交守卫拒绝');let dispatched=0;
  const guard={beforeDispatch:async()=>{throw guardError;},assertDispatch:()=>{},onDispatch:()=>dispatched++};
  await assert.rejects(xfetch('https://api.example.com',undefined,{dispatchGuard:guard}),e=>e===guardError);
  assert.equal(qa.calls.length,0);assert.equal(dispatched,0);
  guard.beforeDispatch=async()=>{};
  await xfetch('https://api.example.com',undefined,{dispatchGuard:guard,metadataOnly:true});
  assert.equal(dispatched,1);
  const ctrl=new AbortController();ctrl.abort();
  await assert.rejects(xfetch('https://api.example.com',{signal:ctrl.signal}),e=>e.name==='AbortError');
  qa.wait=true;
  await assert.rejects(xfetch('https://api.example.com',undefined,{timeoutMs:5}),/经转发节点.*请求超时.*不会自动改为直连/);
});
await test('媒体字节安全响应与敏感元数据请求均透传节点',async()=>{
  reset([provider('one',{mode:'proxy',proxyId:'us'})]);
  const response=await xfetch('https://api.example.com',undefined,{byteSafeResponseHeaders:true,metadataOnly:true});
  assert.equal(response.status,204);
  assert.equal(qa.media[0].proxy.all.url,proxy.url);
  assert.equal(qa.media[0].proxy.all.basicAuth.password,proxy.password);
  assert.ok(response.headers.get('x-test'));
  assert.equal(qa.logs[0].respBody,undefined);
  await xfetch('https://api.example.com',{redirect:'error'},{metadataOnly:true});
  assert.equal(qa.calls[0].init.maxRedirections,0);
});
await test('normalize 兼容旧配置、过滤无效节点并保留悬空 route',()=>{
  useSettings.getState().importSettings({...base,network:{directAll:true},models:{providers:[provider('one')],defaults:{}}});
  assert.deepEqual(useSettings.getState().settings.network.proxies,[]);
  assert.equal(resolveRoute('https://api.example.com').kind,'direct');
  useSettings.getState().importSettings({...base,network:{directAll:false,proxies:[proxy,{...proxy,id:'bad',url:'socks5://bad:1080'}]},models:{providers:[provider('one',{mode:'proxy',proxyId:'bad'})],defaults:{}}});
  assert.equal(useSettings.getState().settings.network.proxies.length,1);
  assert.equal(useSettings.getState().settings.models.providers[0].route.proxyId,'bad');
});
await test('导出去密码、导入按 id 或地址和用户名补回密码',async()=>{
  reset();await exportCfg(true);
  const exported=JSON.parse(qa.saved);
  assert.equal(exported.network.proxies[0].password,'');
  assert.ok(!qa.saved.includes('secret-pass'));
  qa.imported=qa.saved;await importCfg();
  assert.equal(useSettings.getState().settings.network.proxies[0].password,'secret-pass');
  exported.network.proxies[0].id='new';qa.imported=JSON.stringify(exported);await importCfg();
  assert.equal(useSettings.getState().settings.network.proxies[0].password,'secret-pass');
});
// 浏览器分支单独打包，避免模块初始化时的 isTauri 常量影响。
await test('浏览器预览拒绝转发且不调用原生 fetch',async()=>{
  const browser=await build({stdin:{contents:`export * from './src/core/services/http.ts';`,resolveDir:project},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'浏览器边界',setup(b){
    b.onResolve({filter:/(utils|settingsStore|logStore)(\.ts)?$/},a=>({path:a.path.split('/').at(-1).replace(/\.ts$/,''),namespace:'browser'}));
    b.onLoad({filter:/.*/,namespace:'browser'},a=>({contents:({utils:'export const isTauri=false;export const errMsg=e=>e.message;',settingsStore:'export const useSettings=globalThis.__routingQA.store;export const normalizeProxyEndpoint=p=>p;',logStore:'export const redactSecrets=s=>s;export const sanitizeBody=s=>s;export const shouldSkipLog=()=>true;export const useRunLog={};'})[a.path]}));
  }}]});
  qa.store=useSettings;reset([provider('one',{mode:'proxy',proxyId:'us'})]);
  const m={exports:{}};new Function('module','exports','require',browser.outputFiles[0].text)(m,m.exports,require);
  const old=globalThis.fetch;globalThis.fetch=()=>assert.fail('不可发送浏览器请求');
  try{await assert.rejects(m.exports.xfetch('https://api.example.com'),/浏览器预览无法使用服务器转发，请在桌面版运行/);}finally{globalThis.fetch=old;}
});
// 直接驱动设置组件的交互回调，替换宿主与持久化边界，不启动应用。
qa.store=useSettings;
qa.react={
  useState(initial){const f=qa.frame,i=f.index++;if(!(i in f.values))f.values[i]=typeof initial==='function'?initial():initial;return [f.values[i],value=>{f.values[i]=typeof value==='function'?value(f.values[i]):value;}];},
  useEffect(fn){fn();},useRef:value=>({current:value}),
};
qa.jsx=(type,props)=>({type,props:props??{}});
const uiBuild=await build({stdin:{contents:`export {NetworkBackupTab,ProxyNodesCard} from './src/modules/settings/tabs/SplitTabs';export {ModelsTab,ProviderEditor} from './src/modules/settings/tabs/ModelsTab';export {toDraft} from './src/modules/settings/shared';`,resolveDir:project},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'设置组件宿主',setup(b){
  b.onLoad({filter:/[\\/]tabs[\\/](SplitTabs|ModelsTab)\.tsx$/},async a=>({loader:'tsx',contents:await readFile(a.path,'utf8')+(a.path.endsWith('ModelsTab.tsx')?'\nexport {ProviderEditor};':'\nexport {ProxyNodesCard};')}));
  b.onResolve({filter:/^(react|react\/jsx-runtime|react-dom)$|(^|\/)(settingsStore|http|uiStore|utils|usageStore|skillStore|localGgufStore|localAsrStore|modelList|SetUI|kit|PopSelect|NumberInput|ModelPicker|ModelCatalogTools|GgufImportDialog|CodexBridgeCard|LocalAsrCard|VectorPartsCard|ImageRequestSettings)(\.ts)?$/},a=>({path:a.path.split('/').at(-1).replace(/\.ts$/,''),namespace:'ui'}));
  b.onLoad({filter:/.*/,namespace:'ui'},a=>({loader:'js',contents:({
    react:'module.exports=globalThis.__routingQA.react;',
    'jsx-runtime':'exports.jsx=exports.jsxs=globalThis.__routingQA.jsx;exports.Fragment="fragment";',
    'react-dom':'export const createPortal=x=>x;',
    settingsStore:'const a=globalThis.__routingQA.api;export const useSettings=Object.assign(s=>s(a.useSettings.getState()),{getState:a.useSettings.getState});export const normalizeProxyEndpoint=a.normalizeProxyEndpoint,describeModelSelection=a.describeModelSelection,modelKey=a.modelKey,splitModelKey=a.splitModelKey,providersOfRole=a.providersOfRole;',
    http:'export const privateHost=globalThis.__routingQA.api.privateHost;export const xfetch=(...args)=>globalThis.__routingQA.api.xfetch(...args);',
    uiStore:'const s={setSideEditorOpen:()=>{},openSettings:key=>{globalThis.__routingQA.opened=key;}};export const useUi=Object.assign(f=>f(s),{getState:()=>s});export const toast=()=>{};',
    utils:'export const uid=()=>"new-node";export const isTauri=false;export const errMsg=e=>e.message;',
    usageStore:'export const useUsage=()=>{};',skillStore:'export const useSkills=()=>[];',
    localGgufStore:'export const useLocalGguf=s=>s({models:[]});',localAsrStore:'export const useLocalAsr=s=>s({status:{models:[]}});',
    modelList:'export const fetchModelList=()=>{throw Error("不可调用模型接口");};',
    SetUI:'export const SetPage="SetPage",SetCard="SetCard",SetRow="SetRow",SetCollapse="SetCollapse";',
    kit:'export const Switch="Switch",Field="Field",Row="Row";',
    PopSelect:'export const PopSelect="PopSelect",PopLayer="PopLayer";',
    GgufImportDialog:'export const GgufManageDialog="GgufManageDialog";',
  })[a.path]??`export const ${a.path}=${JSON.stringify(a.path)};`}));
}}]});
const uiModule={exports:{}};new Function('module','exports','require',uiBuild.outputFiles[0].text)(uiModule,uiModule.exports,require);
const ui=uiModule.exports;
const nodes=(tree,match)=>{const out=[];function walk(n){if(Array.isArray(n)){n.forEach(walk);return;}if(!n||typeof n!=='object')return;if(match(n))out.push(n);walk(n.props?.children);walk(n.props?.actions);}walk(tree);return out;};
const renderer=(name,props={})=>{const f={values:[],index:0};return()=>{qa.frame=f;f.index=0;return ui[name](props);};};
const click=(tree,label)=>{const button=nodes(tree,n=>n.type==='button'&&n.props.children===label)[0];assert.ok(button,'找到按钮 '+label);return button.props.onClick();};
await test('网络开关保留节点；编辑密码不回显、留空保留且支持清除',()=>{
  const net=renderer('NetworkBackupTab');nodes(net(),n=>n.type==='Switch')[0].props.onChange(false);
  assert.equal(useSettings.getState().settings.network.proxies[0].password,proxy.password);
  const render=renderer('ProxyNodesCard');click(render(),'编辑');
  let tree=render(),password=nodes(tree,n=>n.type==='input'&&n.props.type==='password')[0];
  assert.equal(password.props.value,'');assert.match(password.props.placeholder,/已保存/);
  click(tree,'保存节点');assert.equal(useSettings.getState().settings.network.proxies[0].password,proxy.password);
  click(render(),'编辑');click(render(),'清除已保存密码');click(render(),'保存节点');
  assert.equal(useSettings.getState().settings.network.proxies[0].password,undefined);
});
await test('引用节点删除需确认数量，保留服务商 route 并拒绝后续请求',async()=>{
  reset([provider('one',{mode:'proxy',proxyId:'us'}),provider('two',{mode:'proxy',proxyId:'us'})]);
  const render=renderer('ProxyNodesCard');click(render(),'删除');
  assert.equal(useSettings.getState().settings.network.proxies.length,1);
  assert.ok(nodes(render(),n=>n.props?.role==='alert'&&n.props.children[0]===2).length);
  click(render(),'确认删除');assert.equal(useSettings.getState().settings.network.proxies.length,0);
  assert.equal(useSettings.getState().settings.models.providers[0].route.proxyId,'us');
  await assert.rejects(xfetch('https://api.example.com'),/已不存在/);assert.equal(qa.calls.length,0);
});
await test('连通按钮仅以 GET、8 秒、无 API Key 经过指定节点',async()=>{
  const render=renderer('ProxyNodesCard');click(render(),'测试连通');await new Promise(r=>setImmediate(r));
  assert.equal(qa.calls.length,1);assert.equal(qa.calls[0].url,'https://www.gstatic.com/generate_204');
  assert.equal(qa.calls[0].init.method,'GET');assert.equal(qa.calls[0].init.headers,undefined);
  assert.equal(qa.calls[0].init.proxy.all.url,proxy.url);
  assert.ok(nodes(render(),n=>n.props?.role==='status'&&/连通 · \d+ 毫秒/.test(n.props.children)).length);
});
await test('服务商编辑网络选项与保存 route；私网禁用、无节点跳转',()=>{
  const props={draft:{...ui.toDraft(provider('one',{mode:'proxy',proxyId:'us'})),route:{mode:'proxy',proxyId:'us'}},setDraft:d=>props.draft=d,onSave:d=>qa.savedDraft=d,apiRef:{current:null}};
  const render=renderer('ProviderEditor',props);
  let tree=render(),select=nodes(tree,n=>n.type==='PopSelect'&&n.props.title==='服务商网络出口')[0];
  assert.equal(select.props.value,'proxy:us');assert.ok(select.props.options.every(p=>p.icon));
  select.props.onChange('system');render();props.apiRef.current.save();assert.deepEqual(qa.savedDraft.route,{mode:'system'});
  props.draft={...props.draft,baseUrl:'http://192.168.1.2:8188'};
  assert.equal(nodes(render(),n=>n.type==='PopSelect'&&n.props.title==='服务商网络出口')[0].props.disabled,true);
  reset([],true,[]);props.draft={...props.draft,baseUrl:'https://api.example.com'};
  select=nodes(render(),n=>n.type==='PopSelect'&&n.props.title==='服务商网络出口')[0];
  assert.equal(select.props.options.at(-1).label,'添加转发节点…');select.props.onChange('add-proxy');assert.equal(qa.opened,'network');
});
console.log(JSON.stringify({pass,fail,realRequests:0}));
delete globalThis.__routingQA;delete globalThis.document;
if(fail)process.exitCode=1;
