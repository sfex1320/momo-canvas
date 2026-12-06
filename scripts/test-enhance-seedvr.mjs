import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {virtualListen,routeVirtualServer} from './qa/no-listen-server.mjs';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {mkdir, writeFile, rm} from 'node:fs/promises';
import {join, resolve} from 'node:path';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p15-u5');
assert.match(root.replaceAll('\\', '/'), /^G:\//i, '验收必须在 G 盘工作区运行');
await mkdir(cache, {recursive:true});
for (const key of ['TEMP','TMP','TMPDIR']) process.env[key] = cache;
const evidence = resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-seedvr");
await mkdir(evidence, {recursive:true});
// 这条断言先于实现执行，证明测试确实依赖新增核心，而非伪服务自行通过。
assert.ok(existsSync(join(root, 'src/core/enhanceSeedvr.ts')), '缺少 SeedVR2 核心模块，不能执行增强验收');
const require = createRequire(import.meta.url);
const {build} = createRequire(require.resolve('vite/package.json'))('esbuild');
// 图片入口可逆下架；下方仍直接验保留的图片实现，视频实现不受此标记影响。
const metadata = await build({ entryPoints: [join(root, 'src/core/types.ts')], bundle: true, write: false, platform: 'node', format: 'cjs' });
const meta = { exports: {} }; new Function('module', 'exports', metadata.outputFiles[0].text)(meta, meta.exports);
assert.equal(meta.exports.ENHANCE_ENGINES.find(engine => engine.value === 'seedvr').retired, true, 'SeedVR2 图片新入口应已下架');
assert.throws(() => meta.exports.assertEnhanceEngineActive('seedvr'), /已下架.*vosr.*local/);
assert.doesNotThrow(() => meta.exports.assertEnhanceEngineActive('vosr'));
const legacyEngine = meta.exports.ENHANCE_ENGINES.find(engine => engine.value === 'seedvr');
legacyEngine.retired = false;
assert.doesNotThrow(() => meta.exports.assertEnhanceEngineActive('seedvr'), '只关掉下架标记即可恢复原图片实现入口');
legacyEngine.retired = true;
const runtime = process.env.MOMO_QA_NODE_MODULES ??
  'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const {chromium} = require(join(runtime, 'playwright'));
const checks = [], pageErrors = [], remote = [], cases = new Map(), sockets = new Map(), timers = new Set();
let browser, server, count = 0;
const crcTable = Array.from({length:256}, (_,n) => {
  for (let k=0;k<8;k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function png(width, height, pixel) {
  const chunk = (name, data) => {
    const type = Buffer.from(name), payload = Buffer.concat([type,data]);
    let crc = 0xffffffff;
    for (const byte of payload) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    const length = Buffer.alloc(4), checksum = Buffer.alloc(4);
    length.writeUInt32BE(data.length); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([length,payload,checksum]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height,4);
  header[8]=8;header[9]=6;
  const rows = Buffer.alloc((width*4+1)*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const i=y*(width*4+1)+1+x*4;
    rows.set(pixel(x,y),i);
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
const normalPixel = (x,y) => [30+x*9%180,50+y*13%180,(x*17+y*19)%230,255];
const input = 'data:image/png;base64,'+png(8,6,normalPixel).toString('base64');
const alphaInput = 'data:image/png;base64,'+png(4,4,(x,y)=>[50+x*40,50+y*40,120,[0,64,128,255][x]]).toString('base64');
function schema(renamed=false) {
  const n = renamed
    ? {model:'weight_file',device:'compute_device',cache:'keep_loaded',offload:'storage_device',image:'frames',dit:'transformer',vae:'autoencoder',seed:'fixed_seed',resolution:'short_side',max:'edge_cap',load:'source_file',save:'frames_to_save'}
    : {model:'model',device:'device',cache:'cache_model',offload:'offload_device',image:'image',dit:'dit',vae:'vae',seed:'seed',resolution:'resolution',max:'max_resolution',load:'image',save:'images'};
  const combo = (values,config={})=>renamed?['COMBO',{options:values,...config}]:[values,config];
  const model = values => ({input:{required:{
    [n.model]:combo(values,{display_name:'模型',default:values[0]}),
    [n.device]:combo(['cuda:7','cpu'],{display_name:'运行设备',default:'cuda:7'}),
  },optional:{
    [n.cache]:['BOOLEAN',{default:false,display_name:'缓存模型'}],
    [n.offload]:combo(['none','cpu','cuda:7'],{default:'none',display_name:'卸载设备'}),
    version_specific_option:combo(['declared-value','alternative'],{default:'declared-value'}),
  }}});
  const info = {
    LoadImage:{input:{required:{[n.load]:combo(['existing.png'],{image_upload:true})}},output:renamed?['MASK','IMAGE']:['IMAGE','MASK']},
    SeedVR2LoadDiTModel:{...model(['other_7b.safetensors','seedvr2_ema_3b-Q4_K_M.gguf']),output:['SEEDVR2_DIT']},
    SeedVR2LoadVAEModel:{...model(['ema_vae_fp16.safetensors']),output:['SEEDVR2_VAE']},
    SeedVR2VideoUpscaler:{input:{required:{
      [n.image]:['IMAGE'],[n.dit]:['SEEDVR2_DIT'],[n.vae]:['SEEDVR2_VAE'],
      [n.seed]:['INT',{default:42,min:0,max:4294967295,step:1,display_name:'随机种子'}],
      [n.resolution]:['INT',{default:1080,min:2,max:16384,step:2,tooltip:'Target resolution for the shortest edge in pixels'}],
      [n.max]:['INT',{default:0,min:0,max:16384,step:2,tooltip:'Maximum resolution limit for any dimension'}],
      batch_size:['INT',{default:5,min:1,max:16384,step:4}],
      color_correction:combo(['version-new-correction','lab'],{default:'version-new-correction'}),
      extra_required:['FLOAT',{default:0.375,min:0,max:1}],
    },optional:{unknown_connection:['CUSTOM_TENSOR']}},output:renamed?['STRING','IMAGE']:['IMAGE']},
    PreviewImage:{input:{required:{[n.save]:['IMAGE']}},output:[],output_node:true},
  };
  return {info,n};
}
function fixture(options={}) {
  const id='case-'+(++count), value={id,...schema(options.renamed),uploads:[],submissions:[],requests:[],interrupts:0,clears:0,histories:0,output:png(16,12,normalPixel),...options};
  value.host='http://127.0.0.1:'+port+'/'+id;
  cases.set(id,value);return value;
}
function json(response, data, status=200) {
  response.writeHead(status,{'Content-Type':'application/json'});response.end(JSON.stringify(data));
}
function wsSend(socket,data) {
  if(socket.destroyed)return;
  const bytes=Buffer.from(JSON.stringify(data));let header;
  if(bytes.length<126)header=Buffer.from([0x81,bytes.length]);
  else {header=Buffer.alloc(4);header[0]=0x81;header[1]=126;header.writeUInt16BE(bytes.length,2);}
  socket.write(Buffer.concat([header,bytes]));
}
function soon(callback,ms) {
  const timer=setTimeout(()=>{timers.delete(timer);callback();},ms);timers.add(timer);
}
const selectedPattern=process.argv.find(arg=>arg.startsWith('--case='))?.slice(7);
const selected=selectedPattern?new RegExp(selectedPattern):null;
const port=Number(process.env.MOMO_QA_PORT??1620);
assert.ok(Number.isInteger(port)&&port>0&&port<65536);
async function test(name, fn) {
  if(selected&&!selected.test(name))return;
  const start=performance.now();
  try {await fn();checks.push({name,ok:true,durationMs:Math.round(performance.now()-start)});console.log('通过：'+name);}
  catch(error){checks.push({name,ok:false,error:error.stack??String(error)});console.error('失败：'+name+'\n'+(error.stack??error));}
}
try {
  // 只隔离用户配置和日志存储；生产 HTTP、上传、模板执行、WebSocket、历史回传和像素代码均实际执行。
  const built=await build({
    stdin:{contents:"export * from './src/core/enhanceSeedvr';export * from './src/core/enhanceSeedvrWorkflow';export * from './src/core/enhanceSeedvrPixels';export {readImagePixels} from './src/core/imagePixels';",resolveDir:root},
    bundle:true,write:false,format:'iife',globalName:'seedvr',platform:'browser',logLevel:'silent',
    plugins:[{name:'隔离用户持久化',setup(b){
      b.onResolve({filter:/stores\/(settingsStore|logStore)(\.ts)?$/},a=>({path:a.path.includes('settingsStore')?'settings':'log',namespace:'qa'}));
      b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:a.path==='settings'
        ? "export const useSettings={getState:()=>({settings:{comfy:{host:globalThis.__seedvrHost??''},models:{providers:[]},network:{directAll:false,proxies:[]}}})};"
        : "export const redactSecrets=x=>x;export const sanitizeBody=x=>x;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push(){}})};"}));
    }}],
  });
  const code=built.outputFiles[0].text;
  server=createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://127.0.0.1:'+port);
      if(url.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><meta charset="utf-8"><title>SeedVR2 隔离验收</title><script src="/core.js"></script>');return;}
      if(url.pathname==='/core.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(code);return;}
      if(url.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
      const [id,...segments]=url.pathname.slice(1).split('/'), state=cases.get(id), path='/'+segments.join('/');
      if(!state){json(res,{error:'unknown case'},404);return;}
      state.requests.push({method:req.method,path});
      const chunks=[];for await (const chunk of req)chunks.push(chunk);
      const body=Buffer.concat(chunks);
      if(path==='/system_stats'){
        if(state.offline){req.socket.destroy();return;}
        json(res,{system:{os:'qa'},devices:[{name:'伪造设备，无显卡调用'}]});return;
      }
      if(path==='/object_info'){if(state.objectInfoDelayMs)soon(()=>json(res,state.info,state.objectInfoStatus??200),state.objectInfoDelayMs);else json(res,state.info,state.objectInfoStatus??200);return;}
      if(path==='/upload/image'){
        const form=await new Response(body,{headers:{'Content-Type':req.headers['content-type']}}).formData();
        state.uploads.push(Buffer.from(await form.get('image').arrayBuffer()));
        json(res,{name:'uploaded.png',subfolder:'momo'});return;
      }
      if(path==='/prompt'){
        const submission=JSON.parse(body.toString());state.submissions.push(submission);
        if(state.reject){json(res,{error:{message:'伪造拒绝，不能重试'}},400);return;}
        const promptId='prompt-'+id+'-'+state.submissions.length;state.promptId=promptId;json(res,{prompt_id:promptId});
        const nodes=Object.entries(submission.prompt);
        const node=cls=>nodes.find(([,value])=>value.class_type===cls)[0];
        const events=[
          {type:'executing',data:{node:node('SeedVR2LoadDiTModel'),prompt_id:promptId}},
          {type:'executing',data:{node:node('SeedVR2LoadVAEModel'),prompt_id:promptId}},
          {type:'executing',data:{node:node('SeedVR2VideoUpscaler'),prompt_id:promptId}},
          ...[10,30,60,95].map(value=>({type:'progress',data:{node:node('SeedVR2VideoUpscaler'),value,max:100,prompt_id:promptId}})),
          {type:'executing',data:{node:node('PreviewImage'),prompt_id:promptId}},
        ];
        // 与真实 ComfyUI 一致：执行事件发完之前 history 不报完成。机器繁忙时浏览器的
        // WebSocket 可能晚于提交才连上，先等连接（最多约 2 秒），否则事件丢失、history 抢先完成。
        if(state.noSocket){state.eventsDone=true;return;}
        state.eventsDone=false;
        const emit=(tries=0)=>{
          const socket=sockets.get(submission.client_id);
          if(!socket&&tries<80){soon(()=>emit(tries+1),25);return;}
          events.forEach((event,i)=>soon(()=>{wsSend(socket??{destroyed:true},event);if(i===events.length-1)state.eventsDone=true;},40+i*25));
        };
        emit();
        return;
      }
      if(path.startsWith('/history/')){
        state.histories++;
        if(state.hold||state.eventsDone===false){json(res,{});return;}
        const out=Object.entries(state.submissions[0].prompt).find(([,n])=>n.class_type==='PreviewImage')[0];
        const entry=state.historyError?{status:{status_str:'error',messages:[['execution_error',{exception_message:'模拟推理失败'}]]}}:
          {status:{status_str:'success',completed:true},outputs:state.noOutput?{}:{[out]:{images:[{filename:'result.png',subfolder:'seedvr',type:'temp'}]}}};
        json(res,{[state.promptId]:entry});return;
      }
      if(path==='/view'){
        assert.equal(url.searchParams.get('momo_job_id'),state.promptId,'回传必须绑定当前 prompt');
        assert.equal(url.searchParams.get('type'),'temp','PreviewImage 必须读取临时结果');
        res.writeHead(state.viewError?503:200,{'Content-Type':'image/png'});res.end(state.viewError?'broken':state.output);return;
      }
      if(path==='/interrupt'){state.interrupts++;json(res,{});return;}
      if(path==='/queue'){
        if(req.method==='POST'){const data=JSON.parse(body.toString());if(data.clear)state.clears++;json(res,{});}
        else json(res,{queue_running:state.hold?[[0,state.promptId]]:[],queue_pending:[]});
        return;
      }
      json(res,{error:'unexpected '+path},404);
    }catch(error){json(res,{error:String(error)},500);}
  });
  server.on('upgrade',(req,socket)=>{
    const url=new URL(req.url,'http://127.0.0.1:'+port);
    const state=cases.get(url.pathname.split('/')[1]);
    if(state?.noSocket){socket.destroy();return;}
    const accept=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
    sockets.set(url.searchParams.get('clientId'),socket);
    socket.on('data',data=>{if((data[0]&15)===8)socket.end(Buffer.from([0x88,0]));});
    socket.on('error',()=>{});
  });
  if(process.argv.includes('--no-listen'))virtualListen(server,port);
  await new Promise((resolveListen,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolveListen);});
  const profile=await import('node:fs/promises').then(fs=>fs.mkdtemp(join(cache,'browser-')));
  try {
    browser=await chromium.launchPersistentContext(profile,{headless:true,args:['--disable-gpu']});
    const page=await browser.newPage();
    page.on('pageerror',error=>pageErrors.push(error.message));
    page.on('request',req=>{const u=new URL(req.url());if(!['127.0.0.1'].includes(u.hostname)&&!['data:','blob:'].includes(u.protocol))remote.push(req.url());});
    if(process.argv.includes('--no-listen'))await routeVirtualServer(page,server,port);
    await page.goto('http://127.0.0.1:'+port, { timeout: 120000 });
    const evaluate=(fn,arg)=>page.evaluate(fn,arg);
    const availability=state=>evaluate(host=>seedvr.checkSeedvrAvailability({host}),state.host);
    const run=(state,src=input,target=16,options={})=>evaluate(async({host,src,target,options})=>{
      const progress=[];const result=await seedvr.runSeedvrUpscale(src,target,{host,...options},{onProgress:p=>progress.push(p)});
      return {result,progress};
    },{host:state.host,src,target,options});
    await test('在线并列出 object_info 模型，默认优先 3B Q4',async()=>{
      const f=fixture(),r=await availability(f);
      assert.equal(r.ok,true);assert.equal(r.reason,'ready');
      assert.deepEqual(r.models.dit,f.info.SeedVR2LoadDiTModel.input.required.model[0]);
      assert.equal(r.defaults.dit,'seedvr2_ema_3b-Q4_K_M.gguf');
      assert.equal(r.defaults.vae,'ema_vae_fp16.safetensors');
    });
    await test('无参数预检读取既有地址，未配置返回中文原因',async()=>{
      const f=fixture();
      assert.equal(await evaluate(async host=>{globalThis.__seedvrHost=host;return (await seedvr.checkSeedvrAvailability()).ok;},f.host),true);
      const r=await evaluate(async()=>{globalThis.__seedvrHost='';return seedvr.checkSeedvrAvailability();});
      assert.equal(r.ok,false);assert.equal(r.reason,'unconfigured');assert.match(r.message,/地址/);
    });
    await test('离线返回 ComfyUI 未启动原因',async()=>{
      const r=await availability(fixture({offline:true}));assert.equal(r.ok,false);assert.equal(r.reason,'offline');assert.match(r.message,/ComfyUI.*未启动|ComfyUI.*离线/);
    });
    await test('缺 SeedVR2 节点与 object_info 读取失败有不同原因',async()=>{
      const f=fixture();delete f.info.SeedVR2LoadVAEModel;
      const r=await availability(f);assert.equal(r.reason,'missing_nodes');assert.ok(r.missingNodes.includes('SeedVR2LoadVAEModel'));assert.match(r.message,/节点/);
      const failed=await availability(fixture({objectInfoStatus:503}));assert.equal(failed.reason,'object_info');
    });
    await test('分别拒绝空 DiT / VAE 选项清单',async()=>{
      for(const type of ['SeedVR2LoadDiTModel','SeedVR2LoadVAEModel']){
        const f=fixture();f.info[type].input.required.model=[[],{}];
        const r=await availability(f);assert.equal(r.reason,'missing_models');assert.match(r.message,/模型/);
      }
    });
    await test('工作流按改名输入、V3 枚举、输出类型及默认值组装',async()=>{
      const f=fixture({renamed:true});
      const r=await evaluate(info=>seedvr.buildSeedvrWorkflow(info,{width:3000,height:2000},3840),f.info);
      const wf=r.workflow,n=f.n;
      assert.deepEqual(Object.values(wf).map(n=>n.class_type),['LoadImage','SeedVR2LoadDiTModel','SeedVR2LoadVAEModel','SeedVR2VideoUpscaler','PreviewImage']);
      assert.equal(wf['2'].inputs[n.model],'seedvr2_ema_3b-Q4_K_M.gguf');
      for(const id of ['2','3']){assert.equal(wf[id].inputs[n.cache],true);assert.equal(wf[id].inputs[n.offload],'cpu');assert.equal(wf[id].inputs[n.device],'cuda:7');assert.ok(!('model' in wf[id].inputs));}
      assert.equal(wf['4'].inputs[n.resolution],2560);assert.equal(wf['4'].inputs[n.max],3840);
      assert.deepEqual(wf['4'].inputs[n.image],['1',1]);assert.deepEqual(wf['5'].inputs[n.save],['4',1]);
      assert.equal(wf['4'].inputs.color_correction,'version-new-correction');assert.equal(wf['4'].inputs.extra_required,0.375);
      assert.ok(!('unknown_connection' in wf['4'].inputs));assert.equal(wf['4'].inputs[n.seed],42);
      assert.ok(r.template.params.some(p=>p.kind==='seed'&&p.input===n.seed));
      for(const node of Object.values(wf)){
        const inputs=f.info[node.class_type].input,known={...inputs.required,...inputs.optional};
        for(const name of Object.keys(node.inputs))assert.ok(name in known,node.class_type+'.'+name+' 不得硬写未声明字段');
      }
    });
    await test('长边目标覆盖横图、竖图、方图、奇数及插件步长',async()=>{
      const f=fixture(),r=await evaluate(info=>[
        seedvr.buildSeedvrWorkflow(info,{width:1920,height:1080},3840),
        seedvr.buildSeedvrWorkflow(info,{width:1080,height:1920},3840),
        seedvr.buildSeedvrWorkflow(info,{width:1024,height:1024},4096),
        seedvr.buildSeedvrWorkflow(info,{width:1001,height:667},3001),
      ],f.info);
      assert.deepEqual(r.map(x=>x.target),[{width:3840,height:2160},{width:2160,height:3840},{width:4096,height:4096},{width:3001,height:2000}]);
      assert.equal(r[0].workflow['4'].inputs.resolution,2160);
      assert.equal(r[3].workflow['4'].inputs.max_resolution%2,0);
      assert.ok(r[3].workflow['4'].inputs.max_resolution>=3001);
    });
    await test('选定其他模型，不可用选项与无默认必填输入不提交',async()=>{
      const f=fixture();
      const r=await evaluate(info=>seedvr.buildSeedvrWorkflow(info,{width:8,height:6},16,{ditModel:'other_7b.safetensors',seed:123}),f.info);
      assert.equal(r.workflow['2'].inputs.model,'other_7b.safetensors');assert.equal(r.workflow['4'].inputs.seed,123);
      const unavailable=await run(f,input,16,{ditModel:'uninstalled.gguf'});assert.equal(unavailable.result.ok,false);assert.equal(f.submissions.length,0);
      const f2=fixture();f2.info.SeedVR2VideoUpscaler.input.required.new_required=['CUSTOM_CONFIG'];
      const failed=await run(f2);assert.equal(failed.result.ok,false);assert.match(failed.result.message,/new_required/);assert.equal(f2.submissions.length,0);
    });
    await test('正常 HTTP 上传、固定 seed 排队、实际 PNG 回传及四阶段进度',async()=>{
      const f=fixture(),{result:r,progress}=await run(f,input,16,{seed:123});
      assert.equal(r.ok,true,r.message);assert.equal(r.width,16);assert.equal(r.height,12);
      assert.equal(f.submissions.length,1);assert.equal(f.uploads.length,1);
      assert.equal(f.submissions[0].prompt['4'].inputs.seed,123);
      assert.equal(f.submissions[0].prompt['1'].inputs.image,'momo/uploaded.png');
      assert.equal(r.resized,false);assert.equal(r.alphaPreserved,false);
      assert.ok(r.durationMs>=0);assert.equal(r.warmup.suspected,false);assert.ok(r.stageTimings.length>0);assert.ok(r.stageTimings.every(t=>Number.isFinite(t.ms)&&t.ms>=0));assert.ok(r.stageTimings.some(t=>t.stage==='loading'));
      for(const stage of ['queued','loading','upscaling','decoding'])assert.ok(progress.some(p=>p.stage===stage),stage);
      assert.equal(progress.at(-1).stage,'done');
      const pixels=await evaluate(src=>seedvr.readImagePixels(src),r.src);
      assert.deepEqual([pixels.width,pixels.height],[16,12]);
      assert.equal(f.interrupts,0);assert.equal(f.clears,0);
    });
    await test('改名输入实际执行，固定种子不被模板提交器随机化',async()=>{
      const f=fixture({renamed:true}),{result:r}=await run(f,input,16,{seed:987});
      assert.equal(r.ok,true,r.message);assert.equal(f.submissions[0].prompt['4'].inputs.fixed_seed,987);
      assert.equal(f.submissions[0].prompt['1'].inputs.source_file,'momo/uploaded.png');
      assert.ok(!('image' in f.submissions[0].prompt['1'].inputs));
    });
    await test('白图与黑图均在 Alpha 合回和缩放前被 blank 门禁拒绝',async()=>{
      for(const value of [255,0]){
        const f=fixture({output:png(16,12,()=>[value,value,value,255])}),{result:r}=await run(f);
        assert.equal(r.ok,false);assert.equal(r.reason,'blank');assert.match(r.message,/空白|纯白|纯黑|近乎纯色/);
        assert.ok(r.blank.output.stdDev<3);assert.equal(f.submissions.length,1);
      }
    });
    await test('正常纯白原图不误报，纯色灰图变白仍拒绝',async()=>{
      const white='data:image/png;base64,'+png(8,6,()=>[255,255,255,255]).toString('base64');
      assert.equal((await run(fixture({output:png(16,12,()=>[255,255,255,255])}),white)).result.ok,true);
      const gray='data:image/png;base64,'+png(8,6,()=>[120,120,120,255]).toString('base64');
      assert.equal((await run(fixture({output:png(16,12,()=>[255,255,255,255])}),gray)).result.reason,'blank');
    });
    await test('插件尺寸偏差用非负权重缩放对齐并返回说明',async()=>{
      const f=fixture({output:png(18,14,normalPixel)}),{result:r}=await run(f,input,{width:17,height:13});
      assert.equal(r.ok,true,r.message);assert.equal(r.resized,true);assert.deepEqual([r.width,r.height],[17,13]);
      assert.deepEqual(r.seedvrSize,{width:18,height:14});assert.ok(r.notices.some(x=>/尺寸|对齐/.test(x)));
      assert.deepEqual(await evaluate(async src=>{const p=await seedvr.readImagePixels(src);return [p.width,p.height];},r.src),[17,13]);
    });
    await test('Alpha 留在本地：上传全不透明 RGB，透明/半透明按双线性恢复',async()=>{
      const f=fixture({output:png(8,8,normalPixel)}),{result:r}=await run(f,alphaInput,8);
      assert.equal(r.ok,true,r.message);assert.equal(r.alphaPreserved,true);
      const uploaded='data:image/png;base64,'+f.uploads[0].toString('base64');
      const uploadAlpha=await evaluate(async src=>{const p=await seedvr.readImagePixels(src);return Array.from(p.data).filter((_,i)=>i%4===3);},uploaded);
      assert.ok(uploadAlpha.every(a=>a===255));
      const alpha=await evaluate(async src=>{const p=await seedvr.readImagePixels(src);return Array.from(p.data).filter((_,i)=>i%4===3);},r.src);
      // 4→8 中心对齐双线性；期望独立算出，保留 0/255，不允许振铃越界。
      assert.deepEqual(alpha.slice(0,8),[0,16,48,80,112,160,223,255]);
      assert.deepEqual(alpha.slice(56,64),[0,16,48,80,112,160,223,255]);
    });
    await test('非负权重缩放：上采样不超调、缩小用面积平均',async()=>{
      const r=await evaluate(async()=>{
        const p={width:2,height:1,data:new Uint8ClampedArray([0,0,0,255,255,255,255,255])};
        const up=await seedvr.resizeSeedvrPixels(p,{width:8,height:1});
        const down=await seedvr.resizeSeedvrPixels(p,{width:1,height:1});
        return {up:Array.from(up.data),down:Array.from(down.data)};
      });
      assert.deepEqual(r.up.filter((_,i)=>i%4===0),[0,0,32,96,159,223,255,255]);
      assert.deepEqual(r.down,[128,128,128,255]);
    });
    await test('疑似首次预热阈值不含队列，后续慢任务不冒称首次',async()=>{
      const r=await evaluate(()=>[
        seedvr.seedvrWarmup(18000,true),seedvr.seedvrWarmup(900000,true),
        seedvr.seedvrWarmup(null,true),seedvr.seedvrWarmup(900000,false),
      ]);
      assert.deepEqual(r.map(x=>x.suspected),[false,true,false,false]);
      assert.ok(r[1].thresholdMs>=120000);
    });
    await test('运行取消调用 interruptComfy 并清队列，无第二次提交',async()=>{
      const f=fixture({hold:true});
      const r=await evaluate(async({host,src})=>{
        const controller=new AbortController();
        return seedvr.runSeedvrUpscale(src,16,{host},{signal:controller.signal,onProgress:p=>{if(p.stage==='queued')setTimeout(()=>controller.abort(),100);}});
      },{host:f.host,src:input});
      assert.equal(r.ok,false);assert.equal(r.reason,'cancelled');assert.equal(f.interrupts,1);assert.equal(f.clears,1);assert.equal(f.submissions.length,1);
    });
    await test('已取消的调用不提交、不干扰其他 ComfyUI 队列',async()=>{
      const f=fixture();
      const r=await evaluate(async({host,src})=>{const c=new AbortController();c.abort();return seedvr.runSeedvrUpscale(src,16,{host},{signal:c.signal});},{host:f.host,src:input});
      assert.equal(r.reason,'cancelled');assert.equal(f.submissions.length,0);assert.equal(f.interrupts,0);
    });
    await test('WebSocket 不可用仍以 history 回传完成，不虚报预热',async()=>{
      const f=fixture({noSocket:true}),{result:r}=await run(f);
      assert.equal(r.ok,true,r.message);assert.equal(r.warmup.suspected,false);assert.equal(f.submissions.length,1);
    });
    await test('服务端拒绝和推理错误保留中文原因，禁止自动补跑',async()=>{
      for(const options of [{reject:true},{historyError:true},{noOutput:true}]){
        const f=fixture(options),{result:r}=await run(f);assert.equal(r.ok,false);assert.equal(r.reason,'comfy');assert.ok(r.message.length>5);assert.equal(f.submissions.length,1);
      }
    });
    await test('无效目标、未声明缓存能力在上传前拒绝',async()=>{
      for(const target of [0,NaN,{width:0,height:12}]){
        const f=fixture(),r=(await run(f,input,target)).result;assert.equal(r.ok,false);assert.equal(r.reason,'invalid');assert.equal(f.uploads.length,0);assert.equal(f.submissions.length,0);
      }
      const f=fixture();delete f.info.SeedVR2LoadDiTModel.input.optional.cache_model;
      const r=(await run(f)).result;assert.equal(r.ok,false);assert.match(r.message,/缓存|cache/);assert.equal(f.submissions.length,0);
    });
    await test('预检等待中取消立即结束，后续不上传或中断其他队列',async()=>{
      const f=fixture({objectInfoDelayMs:500});
      const r=await evaluate(async({host,src})=>{
        const c=new AbortController(),timer=setTimeout(()=>c.abort(),100);
        try{return await seedvr.runSeedvrUpscale(src,16,{host},{signal:c.signal});}finally{clearTimeout(timer);}
      },{host:f.host,src:input});
      assert.equal(r.reason,'cancelled');assert.equal(f.uploads.length,0);assert.equal(f.submissions.length,0);assert.equal(f.interrupts,0);
      assert.ok(f.requests.some(r=>r.path==='/object_info'));
    });
    await test('白色透明图案变黑也属于空白退化；正常白色结果保留',async()=>{
      const whiteAlpha='data:image/png;base64,'+png(4,4,x=>[255,255,255,[0,64,128,255][x]]).toString('base64');
      const f=fixture({output:png(8,8,()=>[0,0,0,255])}),r=(await run(f,whiteAlpha,8)).result;
      assert.equal(r.ok,false);assert.equal(r.reason,'blank');
      const good=(await run(fixture({output:png(8,8,()=>[255,255,255,255])}),whiteAlpha,8)).result;
      assert.equal(good.ok,true,good.message);assert.equal(good.alphaPreserved,true);
    });
    await test('空白阈值边界：均值 250/5 或方差足够的高亮图不误拦',async()=>{
      const r=await evaluate(()=>{
        const p=values=>({width:values.length,height:1,data:new Uint8ClampedArray(values.flatMap(v=>[v,v,v,255]))});
        return [[255,255],[0,0],[250,250],[5,5],[248,255],[0,7]].map(values=>seedvr.detectSeedvrBlank(p([20,180]),p(values)).blank);
      });
      assert.deepEqual(r,[true,true,false,false,false,false]);
    });
    await test('大图本地缩放可取消，不阻塞信号处理',async()=>{
      const r=await evaluate(async()=>{
        const c=new AbortController();setTimeout(()=>c.abort(),0);
        try{await seedvr.resizeSeedvrPixels({width:2,height:1,data:new Uint8ClampedArray([0,0,0,255,255,255,255,255])},{width:512,height:512},c.signal);return false;}
        catch(error){return c.signal.aborted&&error.name==='AbortError';}
      });
      assert.equal(r,true);
    });
    await test('当前插件关键输入的代表工作流满足缓存与分块契约',async()=>{
      const f=fixture(),up=f.info.SeedVR2VideoUpscaler.input.required;
      up.resolution=['INT',{default:1080,min:16,max:16384,step:2}];
      up.uniform_batch_size=['BOOLEAN',{default:false}];
      up.color_correction=[['lab','wavelet','wavelet_adaptive','hsv','adain','none'],{default:'lab'}];
      for(const type of ['SeedVR2LoadDiTModel','SeedVR2LoadVAEModel']){
        f.info[type].input.optional.blocks_to_swap=['INT',{default:0,min:0,max:36,step:1}];
      }
      const optional=f.info.SeedVR2LoadVAEModel.input.optional;
      for(const name of ['encode_tiled','decode_tiled'])optional[name]=['BOOLEAN',{default:false}];
      for(const name of ['encode_tile_size','decode_tile_size'])optional[name]=['INT',{default:1024,min:64,step:32}];
      const before=JSON.stringify(f.info);
      const r=await evaluate(info=>seedvr.buildSeedvrWorkflow(info,{width:3000,height:2000},3840),f.info);
      assert.equal(r.workflow['4'].inputs.resolution,2560);assert.equal(r.workflow['4'].inputs.max_resolution,3840);
      assert.equal(r.workflow['4'].inputs.batch_size,1);assert.equal(r.workflow['4'].inputs.uniform_batch_size,false);
      assert.equal(r.workflow['3'].inputs.encode_tiled,true);assert.equal(r.workflow['3'].inputs.decode_tiled,true);
      assert.ok(!('encode_tile_size' in r.workflow['3'].inputs),'未覆盖版本自己的分块尺寸');
      assert.equal(JSON.stringify(f.info),before,'组装不得改写说明书');
    });

    await test('慢回传不计入首次预热：仅推进虚拟计时，不等待真实长任务',async()=>{
      const f=fixture();
      const r=await evaluate(async({host,src})=>{
        const descriptor=Object.getOwnPropertyDescriptor(performance,'now'),now=performance.now.bind(performance);
        const originalFetch=globalThis.fetch;
        let changed=false;
        globalThis.fetch=(...args)=>{
          if(!changed&&String(args[0]).startsWith(host+'/view?')){
            changed=true;Object.defineProperty(performance,'now',{configurable:true,value:()=>now()+900000});
          }
          return originalFetch(...args);
        };
        try{return await seedvr.runSeedvrUpscale(src,16,{host});}
        finally{globalThis.fetch=originalFetch;if(descriptor)Object.defineProperty(performance,'now',descriptor);else delete performance.now;}
      },{host:f.host,src:input});
      assert.equal(r.ok,true,r.message);assert.ok(r.durationMs>900000);
      assert.equal(r.warmup.suspected,false,'媒体回传耗时不能冒称模型首次预热');
      assert.ok(r.warmup.executionMs<120000);
    });
    await test('同设置复跑工作流保持一致，后续调用不标为首次',async()=>{
      const f=fixture(),first=(await run(f)).result,second=(await run(f)).result;
      assert.equal(first.ok,true,first.message);assert.equal(second.ok,true,second.message);
      assert.equal(first.warmup.firstRun,true);assert.equal(second.warmup.firstRun,false);
      assert.equal(f.submissions.length,2);assert.deepEqual(f.submissions[0].prompt,f.submissions[1].prompt);
    });

    assert.deepEqual(pageErrors,[],'浏览器不得发生未捕获异常');
    assert.deepEqual(remote,[],'不得连接真实 ComfyUI、云端或其他网络地址');
  } finally {
    await browser?.close();browser=undefined;
    assert.ok(profile.startsWith(cache+'\\'),'浏览器临时目录必须在本任务缓存内');
    await rm(profile,{recursive:true,force:true});
  }
} finally {
  for(const timer of timers)clearTimeout(timer);
  for(const socket of sockets.values())socket.destroy();
  server?.closeAllConnections();
  if(server)await new Promise(resolveClose=>server.close(resolveClose));
  const summary={task:'p15-u5',port,selectedPattern,realComfy:false,checks,passed:checks.filter(x=>x.ok).length,failed:checks.filter(x=>!x.ok).length,pageErrors,remote};
  await writeFile(join(evidence,'summary.json'),JSON.stringify(summary,null,2)+'\n');
}
assert.ok(checks.length>0,'没有执行任何验收');
assert.equal(checks.filter(x=>!x.ok).length,0,'SeedVR2 定向验收存在失败');
console.log('SeedVR2 隔离验收通过：'+checks.length+' 项；真实 ComfyUI 请求 0。');

