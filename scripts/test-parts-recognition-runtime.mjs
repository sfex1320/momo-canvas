/** P6b 核心识图回归：真实浏览器像素，模型/账本使用内存桩，所有外网请求拦截。 */
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
assert.ok(process.env.MOMO_QA_NODE_MODULES,'请指定 MOMO_QA_NODE_MODULES');
for(const k of ['TEMP','TMP','TMPDIR'])assert.match(process.env[k]??'',/^G:[\\/]/i);
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-recognition-runtime");await mkdir(dir,{recursive:true});
const sheet=await readFile('work/build-cache/parts-fixtures/real-sheet-fWN2EE.png');
const source=`
import * as engine from './src/core/quickElements';import {detectSheetParts} from './src/core/partsDetect';import {loadImg} from './src/core/maskCanvas';
const f=window.parts={engine,listeners:new Set(),calls:[],usage:[],progress:[],reply:[],delay:0};
f.job=()=>f.state.nodes.find(n=>n.id==='source').data.quickElementJob;
f.reset=async src=>{f.calls=[];f.progress=[];f.reply=[];f.delay=0;f.state={activeId:'qa',boards:{},nodes:[{id:'source',type:'image',data:{src}}],
 updateData(id,patch){const node=this.nodes.find(n=>n.id===id);node.data={...node.data,...patch};for(const fn of f.listeners)fn();}};return engine.newQuickElements('source',src,new AbortController().signal);};
f.pixels=async()=>{const i=await loadImg(f.job().sourceSrc),c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;c.getContext('2d').drawImage(i,0,0);return detectSheetParts(c.getContext('2d').getImageData(0,0,c.width,c.height).data,c.width,c.height);};
f.fixture=kind=>{const c=document.createElement('canvas');c.width=2000;c.height=1100;const ctx=c.getContext('2d');ctx.fillStyle='#fff';
 if(kind==='clutter'){const g=ctx.createLinearGradient(0,0,2000,0);g.addColorStop(0,'#123');g.addColorStop(1,'#fda');ctx.fillStyle=g;}ctx.fillRect(0,0,c.width,c.height);
 if(kind==='clean'){ctx.fillStyle='#237f54';ctx.fillRect(100,100,250,300);ctx.fillStyle='#b43c24';ctx.fillRect(1250,500,350,300);}
 if(kind==='fragment'){ctx.fillStyle='#237f54';ctx.fillRect(100,100,900,8);ctx.fillRect(100,100,8,700);ctx.fillRect(400,400,100,150);ctx.fillRect(1500,800,120,100);}
 if(kind==='giant'){ctx.fillStyle='#237f54';ctx.fillRect(100,100,1800,800);ctx.fillRect(200,950,100,100);ctx.fillRect(1400,950,100,100);}return c.toDataURL();};
f.fields=(n=1)=>({name:'构件'+n,role:'subject',text:n===1?'PLAY OUTSIDE':'',appearance:'吐舌奔跑的柯基',colors:'橙黄、奶白',shape:'圆润轮廓',material:'平涂、黑色描边',completion:'补齐尾部',extra:''});
f.requestInfo=async()=>{const call=f.calls.at(-1);return {system:call.system,text:call.msgs[0].text,images:await Promise.all(call.msgs[0].images.map(async src=>{const i=new Image();i.src=src;await i.decode();return {width:i.naturalWidth,height:i.naturalHeight,mime:src.slice(0,src.indexOf(';')),bytes:atob(src.split(',')[1]).length};}))};};
window.partsReady=true;
`;
const stubs={
 board:`export const useBoard={getState:()=>window.parts.state,subscribe:fn=>{window.parts.listeners.add(fn);return()=>window.parts.listeners.delete(fn);}};`,
 settings:`export const useSettings={getState:()=>({settings:{network:{}}})};export const providersOfRole=()=>[];export const splitModelKey=()=>({});export const resolveModelCard=()=>({id:'qa',name:'本地桩',model:'gpt-4o',protocol:'openai'});`,
 assets:`export const useAssets={getState:()=>({collect(){throw Error('不应保存素材')}})};`,
 usage:`export const useUsage={getState:()=>({record:(...args)=>window.parts.usage.push(args)})};`,
 node:`export const nodeMainImage=n=>n?.data.src;`,
 llm:`export const chatStream=async(card,msgs,opts)=>{const f=window.parts;f.calls.push({msgs,system:opts.system});if(f.delay)await new Promise(r=>setTimeout(r,f.delay));opts.signal.throwIfAborted();return {text:JSON.stringify({elements:f.reply})};};`,
 model:`export const generateImage=()=>{throw Error('不应调用绘画模型')};`,
 budget:`export const budgetGate=()=>({});`,price:`export const estimateCost=()=>0;`,
 http:`export const xfetch=()=>{throw Error('不应联网')};`,
};
const keys={'stores/boardStore':'board','stores/settingsStore':'settings','stores/assetStore':'assets','stores/usageStore':'usage',nodeEdit:'node','services/llm':'llm',imageGeneration:'model','capability/budget':'budget',pricing:'price','services/http':'http'};
const bundle=await build({stdin:{contents:source,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'browser',format:'esm',write:false,plugins:[{name:'内存边界',setup(b){b.onResolve({filter:/.*/},a=>{const p=a.path.replace(/\\/g,'/').replace(/\.ts$/,'');const key=Object.keys(keys).find(k=>p===k||p.endsWith('/'+k));if(key)return {path:keys[key],namespace:'stub'};});b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/bundle.js'?'text/javascript':'text/html');res.end(req.url==='/bundle.js'?bundle.outputFiles[0].contents:'<!doctype html><meta charset="utf-8"><script type="module" src="/bundle.js"></script>');});
await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??1970),'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true}),page=await browser.newPage(),checks=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
const check=(name,fn)=>{fn();checks.push(name);console.log('通过：'+name);};
try{
 await page.goto(origin, { timeout: 120000 });await page.waitForFunction(()=>window.partsReady);
 const hybrid=await page.evaluate(async src=>{const f=window.parts,j=await f.reset(src),local=await f.pixels();f.reply=local.parts.map((_,i)=>({index:i+1,...f.fields(i+1),box:[0,0,1,1]}));const job=await f.engine.planQuickElements(j,m=>f.progress.push(m));return {job,local,calls:f.calls.length,request:await f.requestInfo(),progress:f.progress};},'data:image/png;base64,'+sheet.toString('base64'));
 check('纯色真实总稿混合路线只请求一次，AI坐标不改变21个本地框',()=>{assert.equal(hybrid.calls,1);assert.equal(hybrid.job.items.length,21);assert.deepEqual(hybrid.job.items.map(i=>i.box),hybrid.local.parts.map(p=>p.box));assert.deepEqual(hybrid.job.items.map(i=>i.fgBox),hybrid.local.parts.map(p=>p.fgBox));});
 check('混合路线只上传一张编号JPEG，总稿长边1024且字节减少',()=>{assert.equal(hybrid.request.images.length,1);const img=hybrid.request.images[0];assert.equal(img.mime,'data:image/jpeg');assert.deepEqual([img.width,img.height],[1024,768]);assert.ok(img.bytes<sheet.length*.5);});
 check('AI框选自动填写每件spec，描述来自原始总稿',()=>{assert.ok(hybrid.job.items.every(i=>i.spec?.source==='ai'&&i.spec.appearance==='吐舌奔跑的柯基'&&i.spec.material==='平涂、黑色描边'));assert.equal(hybrid.job.items[0].spec.text,'PLAY OUTSIDE');assert.equal(hybrid.job.items[0].spec.extra,'');});
 check('混合提示要求六个简短字段、清楚文字及禁止猜字',()=>{for(const key of ['appearance','colors','shape','material','completion','extra','name','role','text'])assert.ok(hybrid.request.system.includes(key),key);assert.match(hybrid.request.system,/60/);assert.match(hybrid.request.system,/不猜/);});
 check('识图进度包含本地检测、上传识别、解析和已用秒数',()=>{for(const stage of ['本地检测','上传识别','解析'])assert.ok(hybrid.progress.some(s=>s.includes(stage)&&/已用\s*\d+\s*秒/.test(s)),stage);});
 await writeFile(join(dir,'request-bytes.json'),JSON.stringify({original:{width:1448,height:1086,bytes:sheet.length},hybrid:hybrid.request.images},null,2));
 const clutter=await page.evaluate(async()=>{const f=window.parts,src=f.fixture('clutter'),j=await f.reset(src),local=await f.pixels();f.reply=Array.from({length:49},(_,i)=>({...f.fields(i+1),box:[(i%7)/8,Math.floor(i/7)/8,.1,.1]}));const job=await f.engine.planQuickElements(j,m=>f.progress.push(m));return {job,local,calls:f.calls.length,request:await f.requestInfo(),beforeBytes:atob(src.split(',')[1]).length};});
 check('杂乱底由AI同时给框和描述，只请求一次，允许48件',()=>{assert.equal(clutter.local.uniform,false);assert.equal(clutter.calls,1);assert.equal(clutter.job.items.length,48);assert.deepEqual(clutter.job.items[47].box,[5/8,6/8,.1,.1]);assert.ok(clutter.job.items.every(i=>i.spec?.source==='ai'&&!i.fgBox));assert.match(clutter.request.system,/48/);});
 check('AI给框路线上传也缩为1024 JPEG且坐标仍为0..1',()=>{const i=clutter.request.images[0];assert.deepEqual([i.width,i.height],[1024,563]);assert.equal(i.mime,'data:image/jpeg');assert.ok(i.bytes>0&&i.bytes<clutter.beforeBytes);assert.ok(clutter.job.items.every(i=>i.box.every(v=>v>=0&&v<=1)));});
 const manyLocal=await page.evaluate(async()=>{const f=window.parts,c=document.createElement('canvas');c.width=1000;c.height=1000;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,1000,1000);x.fillStyle='#277a44';for(let y=0;y<7;y++)for(let z=0;z<7;z++)x.fillRect(30+z*140,30+y*140,40,40);const j=await f.reset(c.toDataURL());f.reply=Array.from({length:49},(_,i)=>({index:i+1,...f.fields(i+1)}));const job=await f.engine.planQuickElements(j,()=>{});return {job,calls:f.calls.length,request:await f.requestInfo()};});
 check('混合路线本地49件截到48，忽略第49号AI语义而不追加请求',()=>{assert.equal(manyLocal.calls,1);assert.equal(manyLocal.job.items.length,48);assert.ok(manyLocal.job.items.every(i=>i.spec?.source==='ai'&&i.fgBox));assert.ok(manyLocal.request.text.includes('48'));});
 const empty=await page.evaluate(async()=>{const f=window.parts,j=await f.reset(f.fixture('empty'));f.reply=[{...f.fields(),box:[.1,.2,.3,.4]}];const out=await f.engine.planQuickElements(j,()=>{});return {out,calls:f.calls.length};});
 check('均匀但无前景时回退AI给框，仍只有一次请求',()=>{assert.equal(empty.calls,1);assert.equal(empty.out.items.length,1);assert.deepEqual(empty.out.items[0].box,[.1,.2,.3,.4]);});
 for(const kind of ['fragment','giant']){
  const suspect=await page.evaluate(async kind=>{const f=window.parts,j=await f.reset(f.fixture(kind)),local=await f.pixels();f.reply=[{...f.fields(),box:[.6,.4,.2,.3]}];const out=await f.engine.planQuickElements(j,()=>{});return {out,local,calls:f.calls.length,request:await f.requestInfo()};},kind);
  check(`P8 ${kind} 可疑本地结果只请求一次，由AI同时给框与描述`,()=>{assert.equal(suspect.local.uniform,true);assert.ok(suspect.local.parts.length>=3);assert.equal(suspect.calls,1);assert.equal(suspect.out.items.length,1);assert.deepEqual(suspect.out.items[0].box,[.6,.4,.2,.3]);assert.equal(suspect.out.items[0].fgBox,undefined);assert.equal(suspect.out.items[0].spec.source,'ai');assert.ok(!suspect.request.text.includes('总稿已本地框选'));assert.match(suspect.request.system,/"box"/);assert.equal(suspect.request.images.length,1);});
 }
 const naming=await page.evaluate(async()=>{const f=window.parts,j=await f.reset(f.fixture('clean'));let local=await f.engine.detectQuickElementsLocal(j,()=>{});const localCalls=f.calls.length,base=local.items[0];const manual=[{...base,id:'user-name',name:'手改名'},{...base,id:'user-desc',name:'部件 8',description:'手改描述'},{...base,id:'user-spec',name:'部件 9',spec:{appearance:'用户外观',colors:'',shape:'',material:'',text:'',completion:'',extra:'保留',source:'user'}}];
 const items=[{...base,id:'renumber',name:'部件 19'},{...base,id:'merged',name:'部件 2＋部件 3',description:'作为一件组合素材，保持相对位置。'},...manual];local=f.engine.editQuickElements(local,{items});f.reply=items.map((_,i)=>({index:i+1,...f.fields(i+1)}));f.reply.push({index:1,name:'重复不可覆盖'},{index:'1',name:'非法类型'},{index:99,name:'越界'});const after=await f.engine.describeQuickElements(local,m=>f.progress.push(m));return {before:local,after,calls:f.calls.length,localCalls,request:await f.requestInfo()};});
 check('本地框选零模型，AI命名一次自动填spec并保持全部框',()=>{assert.equal(naming.localCalls,0);assert.equal(naming.calls,1);assert.ok(naming.after.items.slice(0,2).every(i=>i.spec?.source==='ai'));assert.deepEqual(naming.after.items.map(i=>i.box),naming.before.items.map(i=>i.box));assert.deepEqual(naming.after.items.map(i=>i.fgBox),naming.before.items.map(i=>i.fgBox));});
 check('AI命名保留source:user、手改名称、手改描述，编号前移和自动组合仍可命名',()=>{assert.deepEqual(naming.after.items.slice(2),naming.before.items.slice(2));assert.equal(naming.after.items[0].name,'构件1');assert.equal(naming.after.items[1].name,'构件2');});
 check('AI命名两张参考都缩小，编号图与总稿维度一致',()=>{assert.equal(naming.request.images.length,2);for(const i of naming.request.images){assert.deepEqual([i.width,i.height],[1024,563]);assert.equal(i.mime,'data:image/jpeg');}});
 const tolerant=await page.evaluate(async()=>{const f=window.parts,j=await f.reset(f.fixture('clutter'));f.reply=[null,3,[],{box:[.1,.1,.2,.2],name:{bad:1},role:99,appearance:['错'],colors:2,shape:null,material:{},text:false,completion:true,extra:[]},{box:[.5,.5,.2,.2],...f.fields(2),spec:{appearance:'嵌套外观',colors:'蓝',text:'可读'}}];const job=await f.engine.planQuickElements(j,()=>{});return job;});
 check('缺失或非法描述字段宽容留空，不报错也不强转成对象字符串',()=>{assert.equal(tolerant.items.length,2);assert.deepEqual(tolerant.items[0].spec,{appearance:'',colors:'',shape:'',material:'',text:'',completion:'',extra:'',source:'ai'});assert.equal(tolerant.items[0].role,'decoration');assert.equal(tolerant.items[0].name,'待确认元素');});
 const missing=await page.evaluate(async()=>{const f=window.parts,j=await f.reset(f.fixture('clean'));f.reply=[{index:1,name:'柯基',role:'subject',appearance:'橙色柯基',colors:[],shape:1,material:null,text:{},completion:false}];const out=await f.engine.planQuickElements(j,()=>{});return out;});
 check('混合语义缺字段或整件缺席仍保留本地框并填空spec，不猜测',()=>{assert.equal(missing.items.length,2);assert.equal(missing.items[0].spec.appearance,'橙色柯基');for(const k of ['colors','shape','material','text','completion','extra'])assert.equal(missing.items[0].spec[k],'');assert.deepEqual(missing.items[1].spec,{appearance:'',colors:'',shape:'',material:'',text:'',completion:'',extra:'',source:'ai'});});
 const timed=await page.evaluate(async()=>{const f=window.parts,j=await f.reset(f.fixture('clean'));f.delay=1250;f.reply=[{index:1,...f.fields()},{index:2,...f.fields(2)}];await f.engine.planQuickElements(j,m=>f.progress.push(m));const before=[...f.progress];await new Promise(r=>setTimeout(r,1050));return {before,after:f.progress,busy:f.engine.quickElementsBusy(j.id)};});
 check('等待AI时秒数递增，结束后清理进度定时器与任务状态',()=>{assert.ok(timed.before.some(s=>/上传识别/.test(s)&&/已用\s*[1-9]\d*\s*秒/.test(s)));assert.deepEqual(timed.after,timed.before);assert.equal(timed.busy,false);});
 const stopped=await page.evaluate(async()=>{const f=window.parts,j=await f.reset(f.fixture('clean'));try{await f.engine.planQuickElements(j,m=>{if(m.includes('本地检测'))f.engine.stopQuickElements(j);});return {};}catch{return {calls:f.calls.length,items:f.job().items,busy:f.engine.quickElementsBusy(j.id)};}});
 check('本地检测阶段停止不会提交模型请求或留下忙状态',()=>{assert.equal(stopped.calls,0);assert.deepEqual(stopped.items,[]);assert.equal(stopped.busy,false);});
 for(const kind of ['clean','clutter'])for(const change of ['stop','source','revision','board']){
  const stale=await page.evaluate(async({kind,change})=>{const f=window.parts,j=await f.reset(f.fixture(kind));f.delay=200;f.reply=[{index:1,...f.fields(),box:[.1,.1,.2,.2]}];let rejected=false;try{await f.engine.planQuickElements(j,m=>{if(!m.includes('上传识别'))return;setTimeout(()=>{if(change==='stop')f.engine.stopQuickElements(j);else if(change==='source')f.state.updateData('source',{src:'changed'});else if(change==='revision')f.state.updateData('source',{quickElementJob:{...f.job(),revision:j.revision+1,requirements:'用户新稿'}});else {f.state.activeId='other';for(const fn of f.listeners)fn();}},20);});}catch{rejected=true;}return {rejected,calls:f.calls.length,items:f.job().items,busy:f.engine.quickElementsBusy(j.id),revision:f.job().revision,requirements:f.job().requirements};},{kind,change});
  check(`${kind}路线 ${change} 保留停止及迟到守卫，一次请求后不写旧结果`,()=>{assert.equal(stale.rejected,true);assert.equal(stale.calls,1);assert.deepEqual(stale.items,[]);assert.equal(stale.busy,false);if(change==='revision'){assert.equal(stale.revision,1);assert.equal(stale.requirements,'用户新稿');}});
 }
 check('浏览器无未捕获异常',()=>assert.deepEqual(errors,[]));
}finally{await writeFile(join(dir,'results.json'),JSON.stringify({checks,errors},null,2));await browser.close();await new Promise(r=>server.close(r));}
console.log(`P6b 识图核心 ${checks.length} 项通过`);
