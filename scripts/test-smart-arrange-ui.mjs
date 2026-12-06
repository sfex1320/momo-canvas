/** 智能排列现场判断：真实画布、真实测量和提示，存储隔离且不调用模型。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer, transformWithEsbuild } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), output = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-i/ui-smart');
const temp = resolve('work/build-cache/ux-i/tmp'), cache = resolve('work/build-cache/ux-i/ui-smart/vite');
const port = Number(process.env.MOMO_QA_PORT ?? 2002);
await Promise.all([output, temp, cache].map(path => mkdir(path, { recursive: true })));
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = temp;
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const fixture = String.raw`
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider,useReactFlow} from '@xyflow/react';
import {SmartCanvas} from '/src/modules/canvas/SmartCanvas';
import {Toasts} from '/src/ui/Toasts';
import {useBoard} from '/src/core/stores/boardStore';
import {useUi} from '/src/core/stores/uiStore';
import {useSettings} from '/src/core/stores/settingsStore';
import {useAgent} from '/src/core/stores/agentStore';
import '/src/styles/theme.css';import '/src/styles/base.css';
const qa=window.smartArrangeQA={board:useBoard,ui:useUi,sequence:0,writes:0};
const prompt=(id,selected)=>({id,type:'prompt',position:{x:100,y:200},selected,data:{status:'idle',text:id==='a'?'A · 选中节点':id==='b'?'B · 选中节点':id==='n1'?'邻居 1':id==='n2'?'邻居 2':'节点 '+id}});
qa.setup=(kind)=>{
 const nodes=kind.startsWith('grid')?Array.from({length:Number(kind.slice(4))},(_,i)=>prompt('grid-'+(i+1),true)):[prompt('a',true),prompt('b',true)];
 if(['neighborRow','neighborColumn','verticalFlow'].includes(kind))nodes.push(prompt('n1',false),prompt('n2',false));
 if(kind==='verticalFlow')for(const n of nodes.filter(n=>['a','n2'].includes(n.id))){n.type='imageGen';n.data={status:'idle',prompt:'',results:[],picked:0,count:1,size:'default',name:n.id==='a'?'A · 下游生成':'邻居 2 · 下游生成'};}
 const edge=(source,target)=>({id:source+'-'+target,source,target,sourceHandle:'out',targetHandle:'in'});
 const edges=kind==='verticalFlow'?[edge('b','a'),edge('n1','n2')]:[];
 const id='smart-arrange-qa-'+(++qa.sequence),meta={id,name:'现场智能排列验收',createdAt:Date.now(),updatedAt:Date.now(),viewport:{x:0,y:0,zoom:1}};
 useBoard.setState({loaded:true,activeId:id,nodes,edges,boards:{[id]:{meta,nodes,edges}},archived:{},canUndo:false,canRedo:false});
 useUi.setState({toasts:[],addMenu:null,tool:'move',zen:false,agentOpen:false,genPanelSuppressed:true});
};
qa.position=(kind)=>{
 const nodes=useBoard.getState().nodes,w=nodes[0].measured.width,h=nodes[0].measured.height;
 let positions={};
 if(kind==='row')positions={b:{x:160,y:220},a:{x:160+w+110,y:244}};
 if(kind==='column')positions={a:{x:240,y:180},b:{x:240+w*.45,y:180+h+80}};
 if(kind==='neighborRow')positions={a:{x:900,y:224},b:{x:900,y:224},n1:{x:100,y:220},n2:{x:100+w+80,y:220}};
 if(kind==='neighborColumn')positions={n1:{x:204,y:80},n2:{x:204,y:80+h+80},a:{x:200,y:80+2*(h+80)+60},b:{x:200+w*.7,y:80+2*(h+80)+60+h*.7}};
 if(kind==='verticalFlow')positions={a:{x:200,y:200},b:{x:200,y:200+h+80},n1:{x:800,y:100},n2:{x:800,y:100+nodes.find(n=>n.id==='n1').measured.height+80}};
 if(kind.startsWith('grid'))positions=Object.fromEntries(nodes.map((n,i)=>[n.id,{x:100+i*(w+80),y:220}]));
 useBoard.setState({nodes:nodes.map(n=>({...n,position:positions[n.id]}))});
 return {w,h};
};
useBoard.setState({init:async()=>{}});
useSettings.setState(s=>({loaded:true,settings:{...s.settings,shortcuts:[]}}));
useAgent.setState({loaded:true,messages:[],draft:'',attachments:[],mediaAttachments:[],running:false,panelWidth:360});
qa.setup('row');
function App(){qa.flow=useReactFlow();return <><div className="workspace" style={{inset:'10px 0 0 0'}}><SmartCanvas/></div><Toasts/></>}
createRoot(document.getElementById('root')).render(<ReactFlowProvider><App/></ReactFlowProvider>);
`;
const persisted = `const memory=new Map();export const loadJSON=async(f,k)=>memory.get(f+':'+k)??null;export const loadJSONChecked=async(f,k)=>({ok:true,value:await loadJSON(f,k)});export const saveJSON=async(f,k,v)=>{memory.set(f+':'+k,structuredClone(v));if(window.smartArrangeQA)window.smartArrangeQA.writes++;};export const releaseJSONStore=async()=>{};`;
const server = await createServer({ root, configFile: false, configLoader: 'runner', cacheDir: cache,
  optimizeDeps: { entries: [], noDiscovery: true, include: [...Object.keys(require('../package.json').dependencies), 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'zustand/react/shallow', 'zustand/shallow', 'opencc-js/t2cn'] },
  logLevel: 'error', server: { host: '::1', port, strictPort: true, hmr: false, open: false },
  plugins: [{ name: 'smart-arrange-ui-fixture', enforce: 'pre', configureServer(s) {
    s.middlewares.use((req, res, next) => { if (req.url?.split('?')[0] !== '/smart-arrange.html') return next();
      res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html lang="zh-CN" data-theme="light"><meta charset="utf-8"><title>现场智能排列验收</title><body><div id="root"></div><script type="module" src="/smart-arrange.tsx"></script></body></html>'); });
  }, resolveId(id) { if (id === '/smart-arrange.tsx') return '\0smart-arrange.tsx'; },
  load(id) { if (id === '\0smart-arrange.tsx') return fixture; if (id.replaceAll('\\', '/').split('?')[0].endsWith('/src/core/persist.ts')) return persisted; },
  transform(code, id) { if (id === '\0smart-arrange.tsx') return transformWithEsbuild(code, id, { loader: 'tsx', jsx: 'automatic' }); } }],
});
await server.listen();
const browser = await chromium.launch({ headless: true }), page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.setDefaultTimeout(10000);
const checks = [], shots = [], scenes = [], grids = [], errors = [], consoleErrors = [], requests = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
await page.route('**/*', route => { const url = route.request().url(); if (/^(data:|blob:)/.test(url) || url.startsWith(`http://[::1]:${port}/`)) return route.continue(); requests.push(url); return route.abort('blockedbyclient'); });
const pause = () => page.waitForTimeout(280);
const toolbar = () => page.getByRole('toolbar', { name: '多选节点工具条' });
const read = () => page.evaluate(() => window.smartArrangeQA.board.getState().nodes.map(n => ({ id: n.id, selected: n.selected, position: n.position, measured: n.measured })));
const fit = async () => { await page.evaluate(() => window.smartArrangeQA.flow.fitView({ padding: .25, duration: 0 })); await pause(); };
const shot = async name => { await page.mouse.move(2, 990); await page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' }); shots.push(name + '.png'); };
const setup = async kind => {
  await page.keyboard.press('Escape'); await page.evaluate(kind => window.smartArrangeQA.setup(kind), kind);
  await page.waitForFunction(() => window.smartArrangeQA.board.getState().nodes.every(n => n.measured?.width && n.measured?.height));
  const dims = await page.evaluate(kind => window.smartArrangeQA.position(kind), kind); await fit(); await toolbar().waitFor(); return dims;
};
const clickSmart = async (count = 1) => {
  const button = toolbar().getByRole('button', { name: '智能排列', exact: true });
  if (await button.count()) {
    if (count === 1) await button.click();
    else await button.evaluate((element, count) => { for (let i=0;i<count;i++) element.click(); }, count);
  } else { await toolbar().getByRole('button', { name: '更多多选操作', exact: true }).click(); await page.locator('.pop-layer .pop-item').filter({ has: page.getByText('智能排列', { exact: true }) }).click(); }
};
const arrange = async (keyboard = false) => {
  await page.evaluate(() => window.smartArrangeQA.ui.setState({toasts:[]}));
  if (keyboard) { await page.locator('.react-flow__pane').focus().catch(() => {}); await page.keyboard.press('Control+Alt+a'); }
  else await clickSmart();
  await page.locator('.toast').last().waitFor(); await pause();
  const message = await page.locator('.toast').last().innerText(); assert.match(message, /间距/); return message;
};
const check = async (name, fn) => { try { await fn(); checks.push({name,passed:true}); console.log('PASS '+name); } catch (error) { checks.push({name,passed:false,error:error.stack}); console.error('FAIL '+name+': '+error.message); await shot('failure-'+checks.length); } };
const sameOutside = (before, after) => assert.deepEqual(after.filter(n => !n.selected), before.filter(n => !n.selected), '未选中节点不动');
const noOverlap = nodes => { for (const a of nodes.filter(n => n.selected)) for (const b of nodes.filter(n => n.id !== a.id)) { const p=a.position,q=b.position; assert.ok(!(p.x<q.x+b.measured.width&&p.x+a.measured.width>q.x&&p.y<q.y+b.measured.height&&p.y+a.measured.height>q.y),a.id+'/'+b.id+' 不重叠'); } };
const byId = rows => Object.fromEntries(rows.map(n => [n.id,n]));
const gateImport = async work => {
  await page.reload({waitUntil:'networkidle',timeout:120000});
  await page.waitForFunction(()=>window.smartArrangeQA&&document.querySelector('.multi-toolbar'));
  await setup('row');
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/src/core/nodeArrange.ts'))),false,'刷新后的计算模块尚未加载');
  let release,requested;
  const blocked=new Promise(resolve=>release=resolve),requestSeen=new Promise(resolve=>requested=resolve);
  const pattern='**/src/core/nodeArrange.ts*';
  await page.route(pattern,async route=>{requested();await blocked;await route.continue();});
  try { await work({release,requestSeen}); }
  finally { release();await page.unroute(pattern); }
};
try {
  await page.goto(`http://[::1]:${port}/smart-arrange.html`, { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForFunction(() => window.smartArrangeQA && document.querySelector('.multi-toolbar'));
  await check('冷加载期间换选区不写回、不提示、不产生撤销',async()=>{
    await gateImport(async({release,requestSeen})=>{
      const before=await read();await clickSmart();await requestSeen;
      await page.evaluate(()=>window.smartArrangeQA.board.setState(s=>({nodes:s.nodes.map(n=>({...n,selected:n.id==='a'}))})));
      release();await page.waitForFunction(()=>!document.querySelector('.react-flow').classList.contains('multi-arranging'));
      assert.deepEqual((await read()).map(n=>[n.id,n.position]),before.map(n=>[n.id,n.position]));
      assert.equal(await page.evaluate(()=>window.smartArrangeQA.ui.getState().toasts.length),0);
      assert.equal(await page.evaluate(()=>window.smartArrangeQA.board.getState().canUndo),false);
    });
  });
  await check('冷加载期间换画布不写回新画布',async()=>{
    await gateImport(async({release,requestSeen})=>{
      await clickSmart();await requestSeen;await setup('column');const before=await read();
      release();await page.waitForFunction(()=>!document.querySelector('.react-flow').classList.contains('multi-arranging'));
      assert.deepEqual(await read(),before);assert.equal(await page.evaluate(()=>window.smartArrangeQA.ui.getState().toasts.length),0);
    });
  });
  await check('冷加载快速连续两次点击按行、列串行完成',async()=>{
    await gateImport(async({release,requestSeen})=>{
      const before=await read();await clickSmart(2);await requestSeen;
      assert.deepEqual(await read(),before,'等待计算模块期间没有提前移动');release();
      await page.waitForFunction(()=>window.smartArrangeQA.ui.getState().toasts.length===2);
      const messages=await page.evaluate(()=>window.smartArrangeQA.ui.getState().toasts.map(t=>t.msg));
      assert.match(messages[0],/一行/);assert.match(messages[1],/一列/);
      const p=byId(await read());assert.equal(p.a.position.x,p.b.position.x);assert.notEqual(p.a.position.y,p.b.position.y);
    });
  });
  await check('热加载快速连续两次点击仍按行、列串行完成',async()=>{
    await setup('row');await clickSmart(2);await page.waitForFunction(()=>window.smartArrangeQA.ui.getState().toasts.length===2);
    const messages=await page.evaluate(()=>window.smartArrangeQA.ui.getState().toasts.map(t=>t.msg));
    assert.match(messages[0],/一行/);assert.match(messages[1],/一列/);
    const p=byId(await read());assert.equal(p.a.position.x,p.b.position.x);assert.notEqual(p.a.position.y,p.b.position.y);
  });
  for (const kind of ['row','column','neighborRow','neighborColumn','verticalFlow']) await check('云白现场：'+kind+'，排列前后、顺序和一次撤销', async () => {
    await setup(kind); const before=await read(); await shot('light-'+kind+'-before');
    const message=await arrange(),after=await read(),p=byId(after); scenes.push({kind,message,before,after}); sameOutside(before,after); noOverlap(after);
    if (kind==='row') { assert.ok(p.b.position.x<p.a.position.x,'保持 B、A 的横向顺序'); assert.equal(p.a.position.y,p.b.position.y); assert.match(message,/行|横/); }
    if (kind==='column') { assert.equal(p.a.position.x,p.b.position.x); assert.ok(p.a.position.y<p.b.position.y); assert.match(message,/列|纵/); }
    if (kind==='neighborRow') { assert.equal(p.a.position.y,p.n1.position.y); assert.equal(p.b.position.y,p.n1.position.y); const ordered=[p.a,p.b].sort((a,b)=>a.position.x-b.position.x); assert.equal(ordered[1].position.x-ordered[0].position.x-ordered[0].measured.width,80); assert.match(message,/80/); assert.match(message,/对齐/); }
    if (kind==='neighborColumn') { assert.equal(p.a.position.x,p.n1.position.x); assert.equal(p.b.position.x,p.n1.position.x); assert.ok(p.a.position.y<p.b.position.y); assert.match(message,/对齐/); }
    if (kind==='verticalFlow') { assert.equal(p.a.position.x+p.a.measured.width/2,p.b.position.x+p.b.measured.width/2); assert.ok(p.b.position.y<p.a.position.y,'上游 B 在下游 A 上方'); assert.equal(await page.locator('.react-flow__edge').count(),2,'真实输入/输出口显示两条数据流连线'); }
    await fit(); await shot('light-'+kind+'-after');
    await page.evaluate(()=>window.smartArrangeQA.board.getState().undo()); assert.deepEqual(await read(),before,'一次撤销恢复全部节点');
  });
  await check('同一选区再点换方向，快捷键沿用换向，选区变化后重置',async()=>{
    await setup('row'); await arrange(); let p=byId(await read()); assert.equal(p.a.position.y,p.b.position.y);
    await arrange(); p=byId(await read()); assert.equal(p.a.position.x,p.b.position.x); assert.notEqual(p.a.position.y,p.b.position.y);
    await arrange(true); p=byId(await read()); assert.equal(p.a.position.y,p.b.position.y); assert.notEqual(p.a.position.x,p.b.position.x);
    await arrange(true); p=byId(await read()); assert.equal(p.a.position.x,p.b.position.x); assert.notEqual(p.a.position.y,p.b.position.y);
    await page.evaluate(()=>window.smartArrangeQA.board.setState(s=>({nodes:s.nodes.map(n=>({...n,selected:n.id==='a'}))}))); await pause();
    await page.evaluate(()=>{const qa=window.smartArrangeQA;qa.board.setState(s=>({nodes:s.nodes.map(n=>({...n,selected:true,position:n.id==='a'?{x:200,y:200}:{x:200,y:200+n.measured.height+90}}))}));}); await pause();
    await arrange(); p=byId(await read()); assert.equal(p.a.position.x,p.b.position.x); assert.notEqual(p.a.position.y,p.b.position.y,'重新选择后按当前竖排判断');
  });
  for(const count of [5,8])await check(count+'节点网格换向改变位置，第三次恢复原布局',async()=>{
    await setup('grid'+count);await arrange();const first=await read();noOverlap(first);
    const shape=nodes=>({rows:new Set(nodes.map(n=>n.position.y)).size,columns:new Set(nodes.map(n=>n.position.x)).size});
    const positions=nodes=>nodes.map(n=>[n.id,n.position]).sort((a,b)=>a[0].localeCompare(b[0]));
    assert.deepEqual(shape(first),{rows:2,columns:4});
    await arrange(true);const second=await read();noOverlap(second);
    assert.deepEqual(shape(second),{rows:4,columns:2});assert.notDeepEqual(positions(second),positions(first),'换向必须实际移动节点');
    await arrange();const third=await read();noOverlap(third);assert.deepEqual(shape(third),{rows:2,columns:4});
    assert.deepEqual(positions(third),positions(first),'第三次按节点ID恢复第一次网格布局');
    grids.push({count,first,second,third});
  });
  for(const theme of ['dark','black'])await check(theme+'主题实际提示可见',async()=>{await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await setup('neighborRow');await arrange();await fit();assert.ok(await page.locator('.toast').last().isVisible());await shot(theme+'-hint');});
  await check('窄窗口工具条和提示在视口内',async()=>{
    await page.setViewportSize({width:650,height:850});await setup('row');await arrange();await fit();
    for(const locator of [toolbar(),page.locator('.toast').last()]){const box=await locator.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=650,'浮层不撑出窄视口');}
    await shot('narrow-hint');
  });
  await check('减少动态效果沿用立即定位',async()=>{
    await page.emulateMedia({reducedMotion:'reduce'});await setup('row');
    const duration=await page.locator('.react-flow__node').first().evaluate(el=>{document.querySelector('.react-flow').classList.add('multi-arranging');return getComputedStyle(el).transitionDuration;});assert.equal(duration,'0s');
    await arrange();assert.equal(await page.locator('.react-flow__node').first().evaluate(el=>getComputedStyle(el).transitionDuration),'0s');await page.emulateMedia({reducedMotion:'no-preference'});
  });
  await check('无页面异常及外部网络',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);});
} catch(error){checks.push({name:'夹具启动或调度',passed:false,error:error.stack});console.error(error);await shot('harness-failure').catch(()=>{});}
finally{
  const result={passed:checks.every(row=>row.passed),checks,scenes,grids,screenshots:shots,errors,consoleErrors,blockedExternalRequests:requests,port};
  await writeFile(join(output,'results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({passed:result.passed,checks:checks.length,failed:checks.filter(row=>!row.passed).map(row=>row.name),screenshots:shots.length,errors},null,2));
  await browser.close();await server.close();if(!result.passed)process.exitCode=1;
}
