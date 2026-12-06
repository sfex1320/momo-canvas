/** 图层组工具条与成员标题：真实组件、隔离存储，不调用宿主或生成服务。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer,transformWithEsbuild} from './qa/p13-integ-vite.mjs';

const require=createRequire(import.meta.url),root=process.cwd();
export const temp=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/qa/group-toolbar'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??temp);
export const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const harness=`import '@xyflow/react/dist/style.css';import {createRoot} from 'react-dom/client';
import {ReactFlow,ReactFlowProvider} from '@xyflow/react';
import {GroupNode} from '/src/modules/canvas/nodes/GroupNode';
import {ImageNode} from '/src/modules/canvas/nodes/ImageNode';
import {NodeShell} from '/src/modules/canvas/NodeShell';
import {MultiSelectionToolbar} from '/src/modules/canvas/MultiSelectionToolbar';
import {PopSelect} from '/src/ui/PopSelect';
import {IcImage,IcTrash} from '/src/ui/icons';
import {useBoard} from '/src/core/stores/boardStore';
import {useSettings} from '/src/core/stores/settingsStore';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';import '/src/modules/canvas/multiSelection.css';
const picture=(color)=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" rx="12" fill="'+color+'"/><circle cx="160" cy="160" r="64" fill="#e0dbc4"/></svg>');
const nodes=[{id:'layers',type:'group',selected:true,position:{x:100,y:120},style:{width:740,height:510},data:{status:'idle',layerGroup:true,layerOutputScale:2}},
 ...['底色','星顶三角主题牌','2027祝福云朵牌'].map((name,i)=>({id:'part-'+i,type:'image',parentId:'layers',position:{x:28+i%2*350,y:86+Math.floor(i/2)*350},data:{name,status:'done',src:picture(['#677e91','#7b8e6e','#b68d73'][i])}})),
 {id:'reference',type:'reference',selected:true,position:{x:920,y:120},data:{status:'idle'}}];
useBoard.setState({activeId:'toolbar-qa',loaded:false,nodes,edges:[],boards:{},archived:{}});
useSettings.setState(s=>({settings:{...s.settings,shortcuts:[]}}));
function Reference({id,selected}){return <NodeShell id={id} title="标准节点工具条" status="idle" selected={selected} width={320} icon={<IcImage size={17}/>} headExtra={<><PopSelect title="标准表头" value="2" options={[{value:'2',label:'2 倍',icon:<IcImage size={14}/>}]} onChange={()=>{}} triggerIcon/><button className="nt-btn"><IcImage size={14}/>标准文字</button></>}><div style={{height:180,padding:20}}>NodeShell 样式对照</div></NodeShell>}
const nodeTypes={group:GroupNode,image:ImageNode,reference:Reference};
function Fixture(){const nodes=useBoard(s=>s.nodes);return <div className="canvas-wrap" style={{inset:0}}><ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes} onNodesChange={useBoard.getState().onNodesChange} defaultViewport={{x:0,y:0,zoom:1}} minZoom={1} maxZoom={1}><MultiSelectionToolbar runnableKinds={[]} onBatchEnhance={()=>{}}/></ReactFlow></div>}
createRoot(document.getElementById('root')).render(<ReactFlowProvider><Fixture/></ReactFlowProvider>);
window.groupToolbarQA={board:useBoard,select(id){useBoard.setState(s=>({nodes:s.nodes.map(n=>({...n,selected:n.id===id}))}));},update(id,data){useBoard.getState().updateData(id,data);}};`;

export async function createQaServer({baseline,cache='toolbar-vite'}={}){
 await mkdir(temp,{recursive:true});
 const allowed=['src/modules/canvas/nodes/GroupNode.tsx','src/modules/canvas/nodes/ImageNode.tsx','src/modules/canvas/NodeShell.tsx','src/modules/canvas/canvas.css','src/ui/PopSelect.tsx'];
 const server=await createServer({root,configFile:false,cacheDir:join(temp,cache),optimizeDeps:{entries:['scripts/qa/group-interactions.html','scripts/qa/canvas-hotkeys.html']},logLevel:'error',server:{host:'::1',port:Number(process.env.MOMO_QA_PORT??1960),strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},plugins:[{
  name:'group-toolbar-fixture',enforce:'pre',configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url?.split('?')[0]!=='/group-toolbar.html')return next();res.setHeader('Content-Type','text/html');res.end('<!doctype html><html data-theme="dark" lang="zh-CN"><meta charset="utf-8"><style>html,body,#root{width:100%;height:100%;margin:0}body{background:var(--bg-canvas)}</style><body><div id="root"></div><script type="module" src="/group-toolbar.tsx"></script></body></html>');});},
  resolveId(id){if(id==='/group-toolbar.tsx')return '\0group-toolbar.tsx';},
  async load(id){if(id==='\0group-toolbar.tsx')return harness;if(baseline){const rel=id.replaceAll('\\','/').slice(root.replaceAll('\\','/').length+1);if(allowed.includes(rel))return readFile(join(baseline,rel),'utf8');}},
  transform(code,id){if(id==='\0group-toolbar.tsx')return transformWithEsbuild(code,id,{loader:'tsx',jsx:'automatic'});}
 }]});
 await server.listen();return server;
}

async function main(){
 await mkdir(evidence,{recursive:true});
 const server=await createQaServer(),browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1420,height:950}});
 const errors=[],checks=[],result={checks,errors,themes:[],port:Number(process.env.MOMO_QA_PORT??1960)};
 page.on('pageerror',e=>errors.push(e.message));
 const check=(name,actual,expected)=>{checks.push({name,actual,expected,passed:JSON.stringify(actual)===JSON.stringify(expected)});assert.deepEqual(actual,expected,name);};
 const style=locator=>locator.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {height:s.height,width:s.width,minHeight:s.minHeight,border:s.borderWidth,radius:s.borderRadius,background:s.backgroundColor,padding:s.padding,gap:s.gap,fontSize:s.fontSize,fontWeight:s.fontWeight,backdrop:s.backdropFilter,shadow:s.boxShadow,opacity:s.opacity,pointerEvents:s.pointerEvents,x:r.x,y:r.y,w:r.width,h:r.height};});
 const head=id=>page.locator(`[data-id="${id}"] .mnode-head`);
 const opacity=id=>head(id).evaluate(el=>getComputedStyle(el).opacity);
 const pause=()=>page.waitForTimeout(240);
 try{
  await page.goto(`http://[::1]:${process.env.MOMO_QA_PORT??1960}/group-toolbar.html`,{waitUntil:'networkidle',timeout:120000});
  await page.waitForFunction(()=>window.groupToolbarQA&&document.querySelectorAll('.mnode').length===4);await pause();await page.mouse.move(1400,820);
  const group=page.locator('[data-id="layers"] .group-node'),bar=group.locator('.gn-actions'),reference=page.locator('[data-id="reference"] .mnode-toolbar');
  await page.locator('.multi-toolbar').waitFor();
  check('多选只显示一条选区工具条',await page.locator('.multi-toolbar').count(),1);
  check('多选标准节点工具条带隐藏标志',await reference.evaluate(el=>el.hidden),true);
  check('多选标准节点工具条不能显示或接收鼠标',await reference.evaluate(el=>({display:getComputedStyle(el).display,pointerEvents:getComputedStyle(el).pointerEvents})),{display:'none',pointerEvents:'none'});
  check('多选组工具条隐藏并让出鼠标',await bar.evaluate(el=>({visibility:getComputedStyle(el).visibility,pointerEvents:getComputedStyle(el).pointerEvents})),{visibility:'hidden',pointerEvents:'none'});
  await page.screenshot({path:join(evidence,'group-toolbar-multi.png'),animations:'disabled'});
  await page.evaluate(()=>window.groupToolbarQA.select('layers'));await pause();
  check('恢复单选后标准节点工具条取消隐藏标志',await reference.evaluate(el=>el.hidden),false);
  check('恢复单选后组选中工具条重新显示',(await style(bar)).opacity,'1');
  check('组工具条复用标准容器',await bar.evaluate(el=>el.classList.contains('mnode-toolbar')),true);
  check('使用真实画布外壳清除原生组底色',await group.locator('..').evaluate(el=>({background:getComputedStyle(el).backgroundColor,padding:getComputedStyle(el).padding})),{background:'rgba(0, 0, 0, 0)',padding:'0px'});
  for(const theme of ['light','dark','black']){
   await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await pause();
   // 多选时单节点工具条按新合同隐藏；分别单选测量，再比较同一套视觉令牌。
   await page.evaluate(()=>window.groupToolbarQA.select('layers'));await pause();
   const a=await style(bar),bounds=await group.boundingBox();
   const text=await style(bar.locator('button.nt-btn').first()),icon=await style(bar.locator('button.icon-btn').last()),trigger=await style(bar.locator('.pop-trigger'));
   await page.evaluate(()=>window.groupToolbarQA.select('reference'));await pause();
   const b=await style(reference),normalText=await style(reference.locator('button.nt-btn').first()),normalIcon=await style(reference.locator('button.icon-btn').last()),normalTrigger=await style(reference.locator('.pop-trigger'));
   for(const key of ['height','padding','gap','backdrop','shadow','border','radius'])check(theme+'容器 '+key,a[key],b[key]);
   check(theme+'相对组框居中',Math.abs(a.x+a.w/2-(bounds.x+bounds.width/2))<1,true);
   check(theme+'上方距离与节点一致',Math.abs(bounds.y-a.y-(120-b.y))<2,true);
   for(const key of ['height','radius','fontSize','fontWeight','padding'])check(theme+'文字按钮 '+key,text[key],normalText[key]);
   for(const key of ['height','width','radius'])check(theme+'图标按钮 '+key,icon[key],normalIcon[key]);
   for(const key of ['height','minHeight','border','background','radius','padding','fontSize','fontWeight'])check(theme+'下拉胶囊 '+key,trigger[key],normalTrigger[key]);
   await page.evaluate(()=>window.groupToolbarQA.select('layers'));await pause();
   check(theme+'所有按钮高度28',await bar.locator('button').evaluateAll(els=>els.every(el=>getComputedStyle(el).height==='28px')),true);
   check(theme+'组选中不会显示全部成员标题',await Promise.all([0,1,2].map(i=>opacity('part-'+i))),['0','0','0']);
   if(theme==='dark'){await page.locator('[data-id="part-1"] .img-main').hover();await pause();}
   const screenshot='group-toolbar-'+theme+'.png';await page.screenshot({path:join(evidence,screenshot),animations:'disabled'});result.themes.push({theme,screenshot,container:a,trigger});
   await page.mouse.move(1400,920);await pause();
  }
  check('组特有与通用操作有分隔',await bar.locator('.nt-sep').count(),1);
  const trigger=bar.locator('.pop-trigger');check('倍率触发器有图标',await trigger.locator('.pt-ic svg').count(),1);
  check('倍率长说明保留为悬停提示',(await trigger.getAttribute('title'))?.includes('合成与 PSD 输出倍率'),true);
  await trigger.click();check('倍率菜单没有长句表头',await page.locator('.pop-layer .pop-title').count(),0);
  check('倍率选项都有图标',await page.locator('.pop-layer .pop-item .pi-icon').count(),3);
  await page.getByText('4 倍',{exact:true}).click();check('倍率选择写回原数据',await page.evaluate(()=>window.groupToolbarQA.board.getState().nodes[0].data.layerOutputScale),4);
  await page.evaluate(()=>window.groupToolbarQA.select('reference'));await pause();
  await reference.locator('.pop-trigger').click();check('既有PopSelect的title仍是表头',await page.locator('.pop-layer .pop-title').innerText(),'标准表头');await page.keyboard.press('Escape');
  await page.mouse.move(1400,820);await pause();
  await page.locator('[data-id="part-1"] .img-main').hover();await pause();check('只显示悬停成员标题',await Promise.all([0,1,2].map(i=>opacity('part-'+i))),['0','1','0']);
  const titleBox=await head('part-1').boundingBox(),toolbarBox=await page.locator('[data-id="part-1"] .mnode-toolbar').boundingBox();check('成员标题与工具条不相交',toolbarBox.y+toolbarBox.height<=titleBox.y,true);
  await page.mouse.move(1400,820);await page.evaluate(()=>window.groupToolbarQA.select('part-2'));await pause();check('只显示选中成员标题',await Promise.all([0,1,2].map(i=>opacity('part-'+i))),['0','0','1']);
  check('取消选择且离开组后工具条收起',(await style(bar)).opacity,'0');
  await group.locator('.gn-title').hover();await pause();check('组悬停显示工具条',(await style(bar)).opacity,'1');
  await page.evaluate(()=>window.groupToolbarQA.update('part-2',{storyTile:true,tileSize:{w:320,h:180}}));await pause();check('分镜标题仍完全隐藏',await head('part-2').evaluate(el=>getComputedStyle(el).display),'none');
  await page.evaluate(()=>window.groupToolbarQA.select('layers'));await bar.getByRole('button',{name:'把整组存为画布模板',exact:true}).click();
  const input=bar.getByPlaceholder('模板名称');check('命名输入28px胶囊',await input.evaluate(el=>({height:getComputedStyle(el).height,radius:getComputedStyle(el).borderRadius})),{height:'28px',radius:await reference.locator('.nt-btn').first().evaluate(el=>getComputedStyle(el).borderRadius)});
  await input.fill('图层组验收');await input.press('Escape');check('Escape退出命名不影响按钮',await bar.getByRole('button',{name:'把整组存为画布模板',exact:true}).count(),1);
  await page.evaluate(()=>window.groupToolbarQA.update('layers',{layerGroup:false}));await pause();
  check('转普通组恢复成员常显标题',await opacity('part-0'),'1');check('普通组复用工具条',await bar.locator('.pop-trigger .pt-ic').count(),1);
  check('页面无异常',errors,[]);result.passed=true;
 }catch(e){result.passed=false;result.failure=e.stack;process.exitCode=1;}
 finally{await writeFile(join(evidence,'runtime-results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));await browser.close();await server.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
