/** VOSR 协议隔离验收：真实模板执行和像素处理，仅替换 ComfyUI 的网络边界。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';

const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/up-s1/vosr');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/up-s1/vosr/evidence');
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
assert.ok(existsSync(join(root,'src/core/enhanceVosr.ts')),'缺少 VOSR 放大模块');
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const host=`http://127.0.0.1:${process.env.MOMO_QA_PORT??1562}`;
const checks=[],unexpected=[],pageErrors=[];
let browser,page,state,serial=0;
const schema=()=>({
  LoadImage:{input:{required:{image:[['input.png'],{image_upload:true}]}},output:['IMAGE','MASK']},
  VOSR2ModelLoader:{input:{required:{model:[['VOSR2']],dtype:[['bf16']]}},output:['VOSR2_MODEL']},
  VOSR2Upscale:{input:{required:{image:['IMAGE'],model:['VOSR2_MODEL'],upscale:['INT',{default:4,min:2,max:4}],seed:['INT',{default:42}],color_alignment:[['wavelet']],tile_size:['INT',{default:512}],tile_overlap:['INT',{default:64}],vae_tile_size:['INT',{default:1024}],vae_tile_overlap:['INT',{default:128}]}},output:['IMAGE']},
  JoinImageWithAlpha:{input:{required:{image:['IMAGE'],alpha:['MASK']}},output:['IMAGE']},
  PreviewImage:{input:{required:{images:['IMAGE']}},output:[],output_node:true},
  ThresholdMask:{input:{required:{mask:['MASK'],value:['FLOAT',{default:.999}]}},output:['MASK']},
  EmptyImage:{input:{required:{width:['INT'],height:['INT'],batch_size:['INT'],color:['INT']}},output:['IMAGE']},
  ImageCompositeMasked:{input:{required:{destination:['IMAGE'],source:['IMAGE'],x:['INT'],y:['INT'],resize_source:['BOOLEAN'],mask:['MASK']}},output:['IMAGE']},
});
async function fixture(options={}){
  state={info:schema(),submissions:[],uploads:[],cancellations:[],queues:[],...options};
  await page.evaluate(t=>{const now=Date.now.bind(Date);Date.now=()=>now()+t;},++serial*61_000);
  return state;
}
async function test(name,fn){try{await fn();checks.push({name,ok:true});console.log('通过：'+name);}catch(e){checks.push({name,ok:false,error:e.stack});console.error('失败：'+name+'\n'+e.stack);}}
const run=(image='opaque',target=16,ctl={})=>page.evaluate(async({host,image,target,ctl})=>{
  const c=new AbortController();let current=true;
  const result=await vosr.runVosrUpscale(window.pics[image],target,{host},{signal:c.signal,
    assertCurrent:()=>{if(!current)throw new DOMException('源图或节点已变化','AbortError');},
    onProgress:p=>{if(p.stage==='queued'){if(ctl.abort)c.abort();if(ctl.stale)current=false;}}
  });
  return result;
},{host,image,target,ctl});
try{
  const built=await build({stdin:{contents:"export * from './src/core/enhanceVosr';export {readImagePixels} from './src/core/imagePixels';",resolveDir:root},bundle:true,write:false,platform:'browser',format:'iife',globalName:'vosr',logLevel:'silent',plugins:[{name:'隔离用户设置与日志',setup(b){
    b.onResolve({filter:/stores\/(settingsStore|logStore)(\.ts)?$/},a=>({path:a.path.includes('settingsStore')?'settings':'log',namespace:'qa'}));
    b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:a.path==='settings'?"export const useSettings={getState:()=>({settings:{models:{providers:[]},network:{directAll:false,proxies:[]}}})};":"export const redactSecrets=x=>x;export const sanitizeBody=x=>x;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push(){}})};"}));
  }}]});
  browser=await chromium.launch({headless:true});page=await browser.newPage();page.on('pageerror',e=>pageErrors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==host){unexpected.push(req.url());return route.abort();}
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(body)});
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>VOSR 隔离验收</title>'});
    if(url.pathname==='/system_stats')return json({system:{os:'隔离测试'},devices:[]},state.offline?503:200);
    if(url.pathname==='/object_info')return json(state.info,state.infoError?503:200);
    if(url.pathname==='/upload/image'){state.uploads.push(req.postDataBuffer());return json({name:'uploaded.png',subfolder:'momo'});}
    if(url.pathname==='/prompt'){state.submissions.push(req.postDataJSON());return json(state.reject?{error:'测试推理拒绝'}:{prompt_id:'vosr-task'},state.reject?400:200);}
    if(url.pathname==='/history/vosr-task')return json(state.hold?{}:{'vosr-task':{status:{completed:true,status_str:state.historyError?'error':'success',messages:['测试推理失败']},outputs:state.noOutput?{}:{'5':{images:[{filename:'vosr.png',type:'temp'}]}}}});
    if(url.pathname==='/view')return route.fulfill({contentType:'image/png',body:Buffer.from(state.output.split(',')[1],'base64')});
    if(url.pathname==='/api/jobs/vosr-task/cancel'){state.cancellations.push(req.postDataJSON());return json({cancelled:true});}
    if(url.pathname==='/queue'){state.queues.push(req.postData());return json({queue_running:[],queue_pending:[]});}
    unexpected.push(url.pathname);return json({},404);
  });
  await page.goto(host, { timeout: 120000 });await page.evaluate(()=>{window.WebSocket=class {constructor(){throw Error('隔离验收禁用真实 WebSocket');}};});await page.addScriptTag({content:built.outputFiles[0].text});
  const pics=await page.evaluate(()=>{
    const png=(w,h,alpha=false)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d'),p=x.createImageData(w,h);for(let y=0;y<h;y++)for(let i=0;i<w;i++)p.data.set([60+i*9%160,90+y*7%150,120,alpha?[0,64,128,255][i%4]:255],(y*w+i)*4);x.putImageData(p,0,0);return c.toDataURL();};
    const edge=document.createElement('canvas');edge.width=2;edge.height=1;edge.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray([255,0,0,255,0,0,0,0]),2,1),0,0);
    window.pics={opaque:png(8,6),alpha:png(4,4,true),output:png(16,12),square:png(8,8),edge:edge.toDataURL()};return window.pics;
  });
  await test('按目标选最小可达整数倍率，超过四倍仍只跑四倍',async()=>{
    const r=await page.evaluate(()=>[8,16,17,24,25,32,48].map(t=>vosr.selectVosrScale({width:8,height:6},t)));
    assert.deepEqual(r,[2,2,3,3,4,4,4]);
  });
  await test('未配置、非本机、离线、说明失败、缺节点和权重各有中文原因',async()=>{
    for(const [options,reason,pattern] of [[{host:''},'unconfigured',/地址/],[{host:'https://example.com'},'non_local',/环回/]]){
      const r=await page.evaluate(o=>vosr.checkVosrAvailability(o),options);assert.equal(r.reason,reason);assert.match(r.message,pattern);
    }
    for(const [patch,reason,pattern] of [[{offline:true},'offline',/未启动|离线/],[{infoError:true},'object_info',/object_info/],[{info:{}},'missing_nodes',/VOSR2ModelLoader/]]){
      await fixture(patch);const r=await page.evaluate(host=>vosr.checkVosrAvailability({host}),host);assert.equal(r.reason,reason);assert.match(r.message,pattern);
    }
    const f=await fixture();f.info.VOSR2ModelLoader.input.required.model=[[]];
    const r=await page.evaluate(host=>vosr.checkVosrAvailability({host}),host);assert.equal(r.reason,'missing_models');assert.match(r.message,/权重|模型/);
  });
  await test('真实内置模板提交、固定种子与最终目标对齐',async()=>{
    const f=await fixture({output:pics.output}),r=await run('opaque',17);assert.equal(r.ok,true,r.message);
    assert.equal(r.modelScale,3);assert.deepEqual(r.modelSize,{width:16,height:12});assert.deepEqual([r.width,r.height],[17,13]);assert.equal(r.resampled,true);
    assert.equal(f.submissions.length,1);assert.equal(f.submissions[0].prompt['3'].inputs.upscale,3);assert.equal(f.submissions[0].prompt['3'].inputs.seed,42);
    assert.ok(Object.values(f.submissions[0].prompt).some(n=>n.class_type==='JoinImageWithAlpha'));assert.ok(!Object.values(f.submissions[0].prompt).some(n=>n.class_type==='SaveImage'));
    assert.ok(r.stageTimings.every(t=>Number.isFinite(t.ms)&&t.ms>=0));assert.equal(r.transparent,false);
  });
  await test('超过模型四倍如实说明重采样',async()=>{
    await fixture({output:pics.output});const r=await run('opaque',48);assert.equal(r.ok,true,r.message);assert.equal(r.modelScale,4);assert.match(r.notices.join('；'),/模型 4× 后重采样到目标/);
  });
  await test('原图 Alpha 缩放合回，全透明 RGB 清零，不透明图强制不透明',async()=>{
    await fixture({output:pics.square});const r=await run('alpha',8);assert.equal(r.ok,true,r.message);assert.equal(r.transparent,true);
    const p=await page.evaluate(async s=>{const p=await vosr.readImagePixels(s);return Array.from(p.data);},r.src);
    assert.deepEqual(p.filter((_,i)=>i%4===3).slice(0,8),[0,16,48,80,112,160,223,255]);assert.deepEqual(p.slice(0,4),[0,0,0,0]);
    await fixture({output:pics.alpha});const opaque=await run('opaque',8);assert.equal(opaque.ok,true,opaque.message);
    const alpha=await page.evaluate(async s=>Array.from((await vosr.readImagePixels(s)).data).filter((_,i)=>i%4===3),opaque.src);assert.ok(alpha.every(x=>x===255));
  });
  await test('运行中取消只取消本 prompt，不调用全局中断或清队列',async()=>{
    const f=await fixture({hold:true});const r=await run('opaque',16,{abort:true});assert.equal(r.reason,'cancelled');assert.equal(f.submissions.length,1);assert.equal(f.cancellations.length,1);assert.deepEqual(f.queues,[]);
  });
  await test('带 Alpha 的模型结果对齐目标时保持边缘颜色，不混入透明黑色',async()=>{
    await fixture({output:pics.edge});const r=await run('edge',3);assert.equal(r.ok,true,r.message);
    const pixels=await page.evaluate(async s=>Array.from((await vosr.readImagePixels(s)).data),r.src);
    assert.deepEqual(pixels.slice(4,8),[255,0,0,128]);
  });
  await test('所有权变化停止采用与定向取消，已取消的请求不提交',async()=>{
    const f=await fixture({output:pics.output});const r=await run('opaque',16,{stale:true});assert.equal(r.ok,false);assert.equal(f.submissions.length,1);assert.equal(f.cancellations.length,1);
    const f2=await fixture();const r2=await page.evaluate(host=>{const c=new AbortController();c.abort();return vosr.runVosrUpscale(window.pics.opaque,16,{host},{signal:c.signal});},host);assert.equal(r2.reason,'cancelled');assert.equal(f2.submissions.length,0);
  });
  await test('服务拒绝、推理错误和无输出均不自动重试或改用别的模型',async()=>{
    for(const patch of [{reject:true},{historyError:true},{noOutput:true}]){const f=await fixture({output:pics.output,...patch});const r=await run();assert.equal(r.ok,false);assert.match(r.message,/VOSR/);assert.equal(f.submissions.length,1);}
  });
  assert.deepEqual(unexpected,[]);assert.deepEqual(pageErrors,[]);
}finally{
  await browser?.close();await writeFile(join(evidence,'vosr-summary.json'),JSON.stringify({checks,unexpected,pageErrors,realGpu:false},null,2));
}
assert.ok(checks.length);assert.equal(checks.filter(x=>!x.ok).length,0,'VOSR 隔离验收存在失败');
console.log(`VOSR 隔离验收通过：${checks.length} 项；真实 ComfyUI/GPU 请求 0。`);
