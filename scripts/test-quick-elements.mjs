import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
assert.ok(existsSync('src/core/quickElementRules.ts'),'快速拆件需要真实 Alpha、输出像素和批量恢复规则');
const bundle=await build({entryPoints:['src/core/quickElementRules.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,require);
const {inspectElementPixels,quickElementRequest,quickElementFingerprint,quickElementReady,quickElementTargets,mergeQuickItems,runQuickQueue,quickElementMeetsSize,composeItemPrompt}=mod.exports;
const detection=await build({entryPoints:['src/core/partsDetect.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const dm={exports:{}};new Function('module','exports','require',detection.outputFiles[0].text)(dm,dm.exports,require);
let checks=0;const check=(name,fn)=>{fn();checks++;console.log(`通过：${name}`);};
const pixels=new Uint8ClampedArray(16*16*4);for(let i=0;i<pixels.length;i+=4){pixels[i]=255;pixels[i+3]=255;}
check('不透明 PNG 与画出来的棋盘格不能充当透明底',()=>assert.equal(inspectElementPixels(pixels,16,16).kind,'opaque'));
check('几乎全透明空层不能充当元素',()=>assert.equal(inspectElementPixels(new Uint8ClampedArray(pixels.length),16,16).kind,'empty'));
check('整张半透明仍不是已抠除背景',()=>{const p=new Uint8ClampedArray(pixels);for(let i=3;i<p.length;i+=4)p[i]=176;assert.equal(inspectElementPixels(p,16,16).kind,'soft-only');});
const alpha=new Uint8ClampedArray(pixels);for(let y=0;y<16;y++)for(let x=0;x<16;x++)if(x<4||x>11||y<4||y>11)alpha[(y*16+x)*4+3]=0;
check('有前景与真正透明底时保留 Alpha 统计',()=>{const r=inspectElementPixels(alpha,16,16);assert.equal(r.kind,'transparent');assert.equal(r.transparentFraction,.75);});
const item={id:'a',name:'白色花瓶',role:'subject',description:'保留轮廓',box:[.1,.1,.3,.6],selected:true,status:'idle'};
const config={resolution:'4K',quality:'high',view:'original'};
const job={id:'q',sourceSrc:'original',sourceSize:{width:2000,height:1000},requirements:'下方装饰合成一件',config,items:[item]};
const card={model:'gpt-image-2.5',protocol:'openai'};
check('仅OpenAI GPT Image 2.5请求真实透明；GPT Image 2与Codex请求纯键色不透明背景',()=>{for(const modelCard of [card,{...card,model:'gpt-image-2'},{...card,protocol:'codex'}]){const r=quickElementRequest(modelCard,config,item,job.sourceSize);if(modelCard===card){assert.equal(r.background,'transparent');assert.match(r.prompt,/输出真正透明 PNG/);}else{assert.equal(r.background,undefined);assert.match(r.prompt,/背景使用均匀纯键色/);assert.match(r.prompt,/输出完全不透明图片/);assert.ok(!r.prompt.includes('输出真正透明 PNG'));assert.ok(!r.prompt.includes('透明边'));}}});
check('旧草稿指纹保持改动前逐字节一致',()=>assert.equal(quickElementFingerprint(job,item),'["original",{"width":2000,"height":1000},"下方装饰合成一件",{"resolution":"4K","quality":"high","view":"original"},"白色花瓶","subject","保留轮廓",null,[0.1,0.1,0.3,0.6]]'));
check('原效果图开关使旧结果失效，缺省与显式开启相同',()=>{const origin={nodeId:'o',src:'origin'},j={...job,origin},r={...item,result:{alpha:{kind:'transparent'},reviewed:true,meetsTarget:true,inputFingerprint:quickElementFingerprint(j,item)}};assert.equal(quickElementReady(j,r),true);assert.equal(quickElementReady({...j,useOriginRef:false},r),false);assert.equal(quickElementFingerprint({...j,useOriginRef:true},item),r.result.inputFingerprint);});
check('仅开启原效果图参考时提示图3的用途与禁止项',()=>{const prompt=quickElementRequest(card,config,item,job.sourceSize,{withOrigin:true}).prompt;assert.match(prompt,/图3是原始立体效果图/);assert.match(prompt,/不得引入透视、厚度、投影/);assert.ok(!quickElementRequest(card,config,item,job.sourceSize).prompt.includes('图3'));assert.ok(!quickElementRequest(card,config,item,job.sourceSize,{withOrigin:false}).prompt.includes('图3'));});
check('高清请求使用裁片比例并超过旧 2K 上限',()=>{const r=quickElementRequest(card,config,item,job.sourceSize);assert.equal(r.size,'2880x2880');assert.equal(r.background,'transparent');assert.equal(r.resolution,'4K');assert.match(r.prompt,/图1.*完整/);assert.match(r.prompt,/图2.*局部/);});
check('原尺寸保留实际局部像素，正面稿可明确去透视',()=>{const r=quickElementRequest(card,{...config,resolution:'original',view:'front'},item,job.sourceSize);assert.equal(r.size,'600x600');assert.match(r.prompt,/正投影/);});
check('艺术字仅按已确认原文生成，不猜乱码',()=>{const r=quickElementRequest(card,config,{...item,role:'text',text:'秋日来信'},job.sourceSize);assert.match(r.prompt,/秋日来信/);});
check('跟随原图也不能将模型降档当作达标',()=>assert.equal(quickElementMeetsSize({w:256,h:256},'600x600','original',{w:600,h:600}),false));
check('原生 Gemini 只有分辨率档时按真实长边核验',()=>{assert.equal(quickElementMeetsSize({w:4096,h:2730},undefined,'4K',{w:600,h:600}),true);assert.equal(quickElementMeetsSize({w:1024,h:1024},undefined,'4K',{w:600,h:600}),false);});
const result={src:'result',rawSrc:'raw',width:2880,height:2880,alpha:inspectElementPixels(alpha,16,16),meetsTarget:true,inputFingerprint:quickElementFingerprint(job,item)};
const done={...item,status:'done',result};
check('P9a 有当前结果即可就绪，人工检查为可选标记',()=>{assert.equal(quickElementReady(job,done),true);assert.equal(quickElementReady(job,{...done,result:{...result,reviewed:true}}),true);});
check('P9a 不透明、半透明和低像素均就绪；empty、无结果与指纹变化不就绪',()=>{for(const kind of ['transparent','opaque','soft-only'])for(const reviewed of [false,true])assert.equal(quickElementReady(job,{...done,result:{...result,alpha:{...result.alpha,kind},meetsTarget:false,reviewed,allowLowerResolution:false}}),true);assert.equal(quickElementReady(job,{...done,result:{...result,alpha:{...result.alpha,kind:'empty'}}}),false);assert.equal(quickElementReady(job,item),false);assert.equal(quickElementReady({...job,requirements:'改为其他元素'},done),false);});
check('失败重试保留成功项且只选未完成项',()=>{const j={...job,items:[done,{...item,id:'b',status:'failed'},{...item,id:'c',status:'stopped'}]};assert.deepEqual(quickElementTargets(j,undefined,true).map(i=>i.id),['b','c']);});
check('P9a 空结果需要重试，低像素和不透明当前结果无需重试',()=>{const j={...job,items:[done,{...done,id:'b',result:{...result,alpha:{...result.alpha,kind:'opaque'},meetsTarget:false}},{...done,id:'c',result:{...result,alpha:{...result.alpha,kind:'empty'}}}]};assert.deepEqual(quickElementTargets(j,undefined,true).map(i=>i.id),['c']);});
// 使用真实组装预览层过滤，仅隔离像素读取、桌面与存储依赖。
// P16：排版边界已移至独立模块，只替换清单内的完整模块名。
// 预览不得触发组装后的收录或报错；入库桥另有真实控制流测试。
const assemblyStubs={'./localEditLandingAssets':['collectLocalEditLanding'],'./stores/uiStore':['pushError'],'./stores/boardStore':['useBoard'],'./nodeEdit':['nodeMainImage'],'./quickElements':['quickElementsBusy'],'./maskCanvas':['loadImg'],'./partsDetect':['detectSheetParts'],'./partsAssemble':['alphaBounds','placementFor','referenceBoundsFor'],'./layerGeometry':['layerOutputSize','layerRect'],'./elementSplit':['layerGroupForExport'],'./layering':['composePositionedLayers','layeredPsdBytes','exportPhotoshopTiff'],'./utils':['dataUrlToBytes','isTauri','sanitizeFilename','uid'],'./productionTools':['productionPrefs','productionRun'],'./partsTextLayout':['partBitmapSrc','partTextState','partTextActive','preparePartText','cachePartTextRendered'],'./partsFontMatch':['partFontIsOpen','partFontDisplayName'],'./services/posterLocal':['posterFonts'],'./partsVector':['partMember','readPartVector','buildPartsSvg']};
const ab=await build({stdin:{contents:"export {partsPreviewLayers} from './src/core/partsAssembly';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'assembly-ready',setup(b){
 b.onResolve({filter:/.*/},a=>a.importer.endsWith('partsAssembly.ts')&&Object.hasOwn(assemblyStubs,a.path)?{path:a.path,namespace:'assembly-test'}:undefined);
 b.onLoad({filter:/.*/,namespace:'assembly-test'},a=>{const names=assemblyStubs[a.path];return{loader:'js',contents:names.map(n=>`export const ${n}=${n==='collectLocalEditLanding'||n==='pushError'?'()=>{throw Error("拆件预览不应触发组装收录");}':n==='partBitmapSrc'?'i=>i.result.src':n==='partTextState'?'i=>i.textConversion':'()=>{}'};`).join('')};});
 }}]});
const am={exports:{}};new Function('module','exports','require',ab.outputFiles[0].text)(am,am.exports,require);
check('P9a 组装预览只使用勾选且就绪件，缺失、空、过期与未勾选均跳过',()=>{const valid={...done,placement:{box:item.box}},low={...valid,id:'b',name:'低像素不透明',result:{...result,meetsTarget:false,alpha:{...result.alpha,kind:'opaque'}}};low.result.inputFingerprint=quickElementFingerprint(job,low);const j={...job,assembly:{background:'transparent'},items:[valid,low,item,{...valid,id:'empty',result:{...result,alpha:{...result.alpha,kind:'empty'}}},{...valid,id:'stale',result:{...result,inputFingerprint:'old'}},{...valid,id:'unchecked',selected:false}]};assert.deepEqual(am.exports.partsPreviewLayers(j).map(i=>i.name),[item.name,'低像素不透明']);});
check('组合拆件合并框与要求，并清除旧结果审阅',()=>{const r=mergeQuickItems([{...done,boxUnlocked:true},{...item,id:'b',name:'树叶',box:[.6,.2,.2,.3]}],['a','b']);assert.equal(r.length,1);assert.deepEqual(r[0].box,[.1,.1,.7000000000000001,.6]);assert.equal(r[0].result,undefined);assert.match(r[0].description,/组合/);});
check('组合本地部件时前景框也合并，混合旧项时清掉不完整前景框',()=>{const a={...item,fgBox:[.125,.125,.25,.25]},b={...item,id:'b',box:[.5,.5,.25,.25],fgBox:[.5,.5,.125,.125]};assert.deepEqual(mergeQuickItems([a,b],['a','b'])[0].fgBox,[.125,.125,.5,.5]);assert.equal(mergeQuickItems([a,{...b,fgBox:undefined}],['a','b'])[0].fgBox,undefined);});
const spec={appearance:'短腿柯基，吐舌奔跑',colors:'橙黄、奶白与黑',shape:'圆润侧身轮廓',material:'平涂、深色描边',text:'',completion:'补齐尾部轮廓',extra:'保留耳部粉色',source:'ai'};
check('结构化描述按固定中文字段组合，空文字不猜测且不混入旧描述',()=>{assert.equal(composeItemPrompt({...item,spec}),'外观：短腿柯基，吐舌奔跑\n色彩：橙黄、奶白与黑\n形状：圆润侧身轮廓\n材质：平涂、深色描边\n补齐要求：补齐尾部轮廓\n用户补充：保留耳部粉色');assert.equal(composeItemPrompt(item),'保留轮廓');assert.equal(composeItemPrompt({...item,spec:{...spec,text:'  PLAY OUTSIDE  '}}).includes('文字原文：PLAY OUTSIDE'),true);});
check('spec 每个字段和来源均进入指纹，旧件仍逐字节不变',()=>{const baseline=quickElementFingerprint(job,{...item,spec});assert.notEqual(baseline,quickElementFingerprint(job,item));for(const key of Object.keys(spec))assert.notEqual(quickElementFingerprint(job,{...item,spec:{...spec,[key]:key==='source'?'user':spec[key]+'改'}}),baseline,key);assert.equal(quickElementFingerprint(job,{...item,spec:undefined}),quickElementFingerprint(job,item));});
check('重绘请求使用组合描述替代旧 description，文字原文与 spec 同源',()=>{const r=quickElementRequest(card,config,{...item,description:'不应发送的旧描述',spec},job.sourceSize);assert.ok(r.prompt.includes(composeItemPrompt({...item,spec})));assert.ok(!r.prompt.includes('不应发送的旧描述'));const text=quickElementRequest(card,config,{...item,role:'text',text:'旧字',spec:{...spec,text:'新字'}},job.sourceSize).prompt;assert.ok(!text.includes('旧字'));assert.match(text,/新字/);});
check('组合有spec的元素保留各件描述，不能仅继承首件spec',()=>{const r=mergeQuickItems([{...item,spec},{...item,id:'b',name:'树叶',spec:{...spec,appearance:'绿色三片叶',extra:'小圆点'}}],['a','b'])[0];const prompt=composeItemPrompt(r);assert.match(prompt,/短腿柯基/);assert.match(prompt,/绿色三片叶/);assert.match(prompt,/小圆点/);});
check('合并逐字段汇总语义，保留旧件要求并清除单件 AI 原值',()=>{const r=mergeQuickItems([{...item,name:'小狗',spec:{...spec,ai:{spec,description:'AI 原稿'}}},{...item,id:'b',name:'标牌',description:'蓝色标牌',spec:{...spec,appearance:'蓝色路牌',colors:'蓝与白',shape:'箭头',material:'磨砂',text:'PLAY',completion:'补齐杆',extra:'保持原字',source:'user'}}],['a','b'])[0];for(const [key,value]of Object.entries({appearance:'蓝色路牌',colors:'蓝与白',shape:'箭头',material:'磨砂',text:'PLAY',completion:'补齐杆',extra:'保持原字'}))assert.ok(r.spec[key].includes(value),key);assert.equal(r.spec.source,'user');assert.equal(r.spec.ai,undefined);});
const events=[],processed=[];
await runQuickQueue(['a','b','c'],new AbortController().signal,async id=>{processed.push(id);if(id==='b')throw Error('返回失败');return id;},(id,state)=>events.push([id,state]));
check('批次中间失败不丢弃前后成功结果',()=>{assert.deepEqual(processed,['a','b','c']);assert.deepEqual(events.filter(([,s])=>s==='done').map(([id])=>id),['a','c']);});
const abort=new AbortController(),cancelled=[];
await runQuickQueue(['a','b'],abort.signal,async()=>{abort.abort();return '迟到结果';},(id,state)=>cancelled.push([id,state]));
check('停止后不采用迟到成功，也不提交剩余任务',()=>{assert.ok(!cancelled.some(([,s])=>s==='done'));assert.deepEqual(cancelled.filter(([,s])=>s==='stopped').map(([id])=>id),['a','b']);});
const p8Failures=[];
const p8=(name,fn)=>{try{check(name,fn);}catch(e){p8Failures.push(name);console.error(`失败：${name}：${e.message}`);}};
for(const [w,h]of [[530,140],[505,140],[140,530],[420,140],[140,420],[505,168]])for(const resolution of ['original','2K','4K'])p8(`P8 ${w}×${h} ${resolution} 补画布后比例合法且留取整余量`,()=>{
 const r=quickElementRequest(card,{...config,resolution},{...item,box:[0,0,1,1]},{width:w,height:h}),[rw,rh]=r.size.split('x').map(Number);
 assert.ok(rw/rh<=2.95&&rh/rw<=2.95,`${r.size}须在1/2.95–2.95内`);assert.match(r.prompt,w>h?/本件为扁长素材/:/本件为细长素材/);assert.match(r.prompt,/多余区域保持透明/);
});
p8('P8 非GPT像素档位也可容纳超宽与超高件',()=>{for(const model of ['seedream-4','flux-kontext','qwen-image','generic'])for(const [w,h]of [[530,140],[140,530]])assert.ok(quickElementRequest({...card,model},config,{...item,box:[0,0,1,1]},{width:w,height:h}).size);});
p8('P8 原生Gemini的比例枚举边界也保留主体并补指定不透明背景',()=>{for(const [w,h,aspect]of [[530,140,'21:9'],[140,530,'9:16']]){const r=quickElementRequest({model:'gemini-image',protocol:'gemini'},config,{...item,box:[0,0,1,1]},{width:w,height:h});assert.equal(r.aspect,aspect);assert.equal(r.background,undefined);assert.match(r.prompt,/多余区域使用上述指定的不透明背景/);assert.match(r.prompt,/输出完全不透明图片/);}});
p8('P8 同一件请求按像素紧框、fgBox、box顺序取比例，裁片框不改',()=>{
 const source={width:1000,height:1000},i={...item,box:[.1,.1,.8,.8],fgBox:[.2,.2,.6,.3]};
 const req=opts=>quickElementRequest(card,{...config,resolution:'2K'},i,source,opts),ratio=r=>{const [w,h]=r.size.split('x').map(Number);return w/h;};
 assert.ok(Math.abs(ratio(req({referenceBounds:{w:450,h:300}}))-1.5)<.02);
 assert.ok(Math.abs(ratio(req())-2)<.02);assert.deepEqual(i.box,[.1,.1,.8,.8]);
 assert.equal(ratio(quickElementRequest(card,config,{...i,fgBox:undefined},source)),1);
});
p8('P8 提示要求外轮廓贴边且不再追加旧留白句，紧框参数不改变旧指纹',()=>{
 const before=quickElementFingerprint(job,item),r=quickElementRequest(card,config,item,job.sourceSize,{referenceBounds:{w:600,h:400}});
 assert.match(r.prompt,/本件外轮廓须铺满画布/);assert.match(r.prompt,/约留 1% 透明边/);assert.match(r.prompt,/严格保持图2中本件的外轮廓宽高比例，不缩小、不加额外边距/);assert.ok(!r.prompt.includes('主体完整居中，四周保留少量空白'));assert.equal(quickElementFingerprint(job,item),before);
});
p8('P8 可疑结果纯函数：紧框80%重叠、三件以上60%巨框与正常范围',()=>{
 const suspicious=dm.exports.partsDetectionSuspicious;assert.equal(typeof suspicious,'function');
 const p=box=>({box,fgBox:box,area:box[2]*box[3]});
 assert.equal(suspicious([p([0,0,.5,.5]),p([.1,.1,.2,.2])]),true);
 assert.equal(suspicious([p([0,0,.4,.4]),p([.08,0,.4,.4])]),true);
 assert.equal(suspicious([p([0,0,.4,.4]),p([.081,0,.4,.4])]),false);
 assert.equal(suspicious([p([0,0,1,.61]),p([0,.7,.1,.1]),p([.3,.7,.1,.1])]),true);
 assert.equal(suspicious([p([0,0,1,.6]),p([0,.7,.1,.1]),p([.3,.7,.1,.1])]),false);
 assert.equal(suspicious([p([0,0,1,.7]),p([0,.8,.1,.1])]),false);
 assert.equal(suspicious([{box:[0,0,.6,.6],fgBox:[0,0,.2,.2]},{box:[0,0,.6,.6],fgBox:[.3,.3,.2,.2]}]),false);
 assert.equal(suspicious([]),false);
});
assert.deepEqual(p8Failures,[],'P8新增规则均须通过');
console.log(`快速拆件规则 ${checks} 项通过`);
