// 本地配字：真实渲染和逐像素复核；模型、资产持久化和画布端口全部离线。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
const root=process.cwd(),require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const built=await build({stdin:{contents:"export * from './src/core/agentRuntime/derivedCapabilities/imageEdit';export {CAPTION_FIELD_SCHEMAS} from './src/core/imageCaption';",resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent'});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);
const {imageEditCapability:c}=mod.exports;
assert(c.engines.includes('caption'),'图片编辑必须登记免费本地配字');
let checks=1;
const check=(value,message)=>{assert(value,message);checks++;};
for(const data of [{operation:'caption',text:'收到'},{operation:'caption',text:'谢谢\n老板',position:'top',size:.16,color:'#fff',strokeColor:'#123456',strokeWidth:0,font:'auto',bold:false}]){assert.doesNotThrow(()=>c.validate(data));checks++;}
for(const data of [{operation:'caption'},{operation:'caption',text:''},{operation:'caption',text:'字'.repeat(41)},{operation:'caption',text:'一\n二\n三'},{operation:'caption',text:'收到',size:.01},{operation:'caption',text:'收到',size:.31},{operation:'caption',text:'收到',color:'red'},{operation:'caption',text:'收到',strokeColor:'#xxxxxx'},{operation:'caption',text:'收到',font:'非法,字体'},{operation:'caption',text:'收到',bold:'true'},{operation:'caption',text:'收到',position:'left'},{operation:'caption',text:'收到',strokeWidth:-1},{operation:'caption',text:'收到',modelId:'paid'},{operation:'caption',text:'收到',results:['spoof']}]){assert.throws(()=>c.validate(data));checks++;}
check(c.costClassFor({operation:'caption',text:'收到'})==='free-local','配字免费本地');
check(c.sectionPatternFor({operation:'caption'}).test('表情包配字'),'配字分区识别');
check(c.sectionPatternFor({operation:'caption'}).test('加字'),'加字分区识别');
check(c.sectionPatternFor({operation:'caption'}).test('文字'),'文字分区识别');
check(c.purpose.includes('caption：在图上本地排字，不调用模型，适合表情包/贴纸配字；文字须是用户给出或计划里确定的原文'),'规划说明要约束原文');
const variants=c.schemaVariants().filter(v=>v.properties.operation.const==='caption');
assert.equal(variants.length,1);checks++;
assert.deepEqual(variants[0].required,['operation','text']);checks++;
for(const [field,schema] of Object.entries(mod.exports.CAPTION_FIELD_SCHEMAS)){assert.deepEqual(variants[0].properties[field],schema,'Agent schema须直接复用配字参数 '+field);checks++;}
assert.deepEqual(Object.keys(variants[0].properties).sort(),['operation','text','position','size','color','strokeColor','strokeWidth','font','bold','captionStyle'].sort());checks++;
const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk-caption/agent'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/stk-caption/agent-evidence');
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});
const port=Number(process.env.MOMO_QA_PORT);assert(Number.isInteger(port)&&port>=1&&port<=65535,'请通过 MOMO_QA_PORT 提供合法测试端口');
const origin='http://127.0.0.1:'+port,entry=path.join(cache,'caption-agent.html');
await fs.writeFile(entry,`<!doctype html><meta charset="utf-8"><script type="module">
import {runAgentImageCaption,inspectAgentImageCaption} from '/src/core/agentRuntime/derivedImageCaption.ts';
import {imageEditCapability as capability} from '/src/core/agentRuntime/derivedCapabilities/imageEdit.ts';
import {readImagePixels,canvasPng} from '/src/core/imagePixels.ts';
import {runAgentNewDerivedNode,readAgentNewDerivedFacts} from '/src/core/agentRuntime/derivedNodeHost.ts';
let browserChecks=0;const assert=(v,m)=>{if(!v)throw Error(m);browserChecks++;};
window.captionAgentQA={done:false};
try {
 const sourceCanvas=document.createElement('canvas');sourceCanvas.width=320;sourceCanvas.height=240;const ctx=sourceCanvas.getContext('2d');
 ctx.fillStyle='#2b6183';ctx.fillRect(0,0,320,240);ctx.clearRect(0,0,80,240);ctx.fillStyle='rgba(120,180,220,.5)';ctx.fillRect(80,0,50,240);
 const source=await canvasPng(sourceCanvas),input={operation:'caption',text:'收到',position:'bottom',font:'不存在的本机字体',captionStyle:'cartoon'};
 const before=await readImagePixels(source),result=await runAgentImageCaption(source,input),output=result.outputs[0];
 assert(result.outputs.length===1,'配字只能产生一张输出');assert(output.w===320&&output.h===240,'保持原尺寸');
 const facts=await inspectAgentImageCaption(source,result.outputs,input),actual={width:320,height:240,outputIndex:0,captionFacts:facts};
 const complete={...input,status:'done',result:output.src},quality=capability.outputChecks(complete,actual);
 assert(quality.length>=6&&quality.every(q=>q.passed),'真实配字必须通过全部检查：'+JSON.stringify(quality));
 assert(typeof facts.fontUsed==='string'&&facts.fontUsed.length>0,'记录实际字体');assert(result.reportDetail.includes(facts.fontUsed),'结果说明实际字体');
 const after=await readImagePixels(source);assert(before.data.every((v,i)=>v===after.data[i]),'源图像素不变');
 const wrongSize=document.createElement('canvas');wrongSize.width=319;wrongSize.height=240;wrongSize.getContext('2d').drawImage(sourceCanvas,0,0);
 const sizeFacts=await inspectAgentImageCaption(source,[{src:await canvasPng(wrongSize),w:320,h:240}],input);
 assert(capability.outputChecks(complete,{...actual,captionFacts:sizeFacts}).some(q=>!q.passed&&q.rule==='derived-dimensions'),'实际文件尺寸错误必须拒绝');
 const noChange=await inspectAgentImageCaption(source,[{src:source,w:320,h:240}],input);
 assert(capability.outputChecks(complete,{...actual,captionFacts:noChange}).some(q=>!q.passed&&q.rule==='derived-caption-change'),'未画字的源图不能冒认结果');
 const image=await new Promise(resolve=>{const img=new Image();img.onload=()=>resolve(img);img.src=output.src;});
 const tamper=document.createElement('canvas');tamper.width=320;tamper.height=240;const tc=tamper.getContext('2d');tc.drawImage(image,0,0);tc.fillStyle='#ff0000';tc.fillRect(0,0,1,1);
 const badOutside=await inspectAgentImageCaption(source,[{src:await canvasPng(tamper),w:320,h:240}],input);
 assert(capability.outputChecks(complete,{...actual,captionFacts:badOutside}).some(q=>!q.passed&&q.rule==='derived-preserved-pixels'),'字框外一像素被改也须拒绝');
 tc.drawImage(image,0,0);tc.fillRect(Math.floor(facts.box.x+facts.box.w/2),Math.floor(facts.box.y+facts.box.h/2),1,1);
 const badInside=await inspectAgentImageCaption(source,[{src:await canvasPng(tamper),w:320,h:240}],input);
 assert(capability.outputChecks(complete,{...actual,captionFacts:badInside}).some(q=>!q.passed&&q.rule==='derived-caption-font'),'字框内任意改图不能伪造实际字体证明');
 const countFacts=await inspectAgentImageCaption(source,[output,output],input);assert(capability.outputChecks(complete,{...actual,captionFacts:countFacts}).some(q=>!q.passed&&q.rule==='derived-count'),'重复结果不能通过');
 assert(capability.outputChecks(complete,{width:320,height:240}).some(q=>!q.passed),'缺失像素证明不能通过');
 const controller=new AbortController();controller.abort();let cancelled=false;try{await runAgentImageCaption(source,input,controller.signal);}catch(e){cancelled=e.name==='AbortError';}assert(cancelled,'取消后不生成结果');
 let stale=false;try{await runAgentImageCaption(source,input,undefined,()=>{},()=>{throw Error('stale');});}catch(e){stale=e.message==='stale';}assert(stale,'过期执行不可继续');
 const board={activeId:'board',nodes:[{id:'source',type:'image',data:{src:source,status:'done'}},{id:'caption',type:'imageEdit',data:{...input,status:'idle'}}],updateData(id,patch){Object.assign(this.nodes.find(n=>n.id===id).data,patch);}};
 window.__captionStore={board,assets:[],collects:0};const originalSource=JSON.stringify(board.nodes[0]);
 await runAgentNewDerivedNode('caption',[source],{assertCurrent(){}});
 const node=board.nodes[1];assert(node.data.status==='done'&&node.data.productionReady===true,'实际Host执行并采用本地配字');assert(node.data.results.length===1&&node.data.derivedAssetIds.length===1,'采用一个新结果');
 assert(JSON.stringify(board.nodes[0])===originalSource,'Host不得改原节点');assert(window.__captionStore.collects===1,'只收录新结果');
 const hostFacts=await readAgentNewDerivedFacts('imageEdit',source,[{src:node.data.result,w:320,h:240}],node.data);assert(hostFacts.captionFacts.fontUsed===facts.fontUsed,'Host审核重新读取实际字体');
 window.captionAgentQA={done:true,checks:browserChecks,fontUsed:facts.fontUsed,box:facts.box,quality,hostReady:node.data.productionReady};
}catch(e){window.captionAgentQA={done:true,error:e.stack??String(e)};}
</script>`);
const ports={
 boardStore:`export const useBoard={getState:()=>window.__captionStore.board};`,
 assetStore:`export const useAssets={getState:()=>({collect:async input=>{const q=window.__captionStore,id='caption-asset-'+(++q.collects),asset={id,path:input.src,...input};q.assets.push(asset);return asset;}})};`,
 assetFiles:`export const assetUrl=src=>src;`,
 utils:`export const isTauri=false;export const errMsg=e=>e instanceof Error?e.message:String(e);`,
};
const server=await createServer({root,configFile:false,cacheDir:path.join(cache,'vite'),optimizeDeps:{entries:[]},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},plugins:[{name:'caption-host-offline-ports',enforce:'pre',resolveId(id,importer){if(importer?.replaceAll('\\','/').endsWith('/agentRuntime/derivedNodeHost.ts')){const key=id.split('/').at(-1);if(ports[key])return '\0caption-port:'+key;}},load(id){if(id.startsWith('\0caption-port:'))return ports[id.slice('\0caption-port:'.length)];}}],esbuild:{jsx:'automatic'}});
const {chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
let browser;const errors=[],requests=[];
try {
 await server.listen();browser=await chromium.launch({headless:true,args:['--explicitly-allowed-ports='+port],executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe'});const page=await browser.newPage();page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin&&!['data:','blob:'].includes(u.protocol)){requests.push(u.origin);return route.abort();}return route.continue();});
 await page.goto(origin+'/'+path.relative(root,entry).replaceAll('\\','/'), { timeout: 120000 });await page.waitForFunction(()=>window.captionAgentQA?.done,{timeout:45000});const result=await page.evaluate(()=>window.captionAgentQA);
 assert.equal(result.error,undefined,result.error);assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);checks+=result.checks;
 await fs.writeFile(path.join(out,'agent-caption-summary.json'),JSON.stringify({exitCode:0,checks,browser:result,errors,externalRequests:requests},null,2));console.log('PASS '+checks+' caption schema / execution / real-pixel / quality gate assertions');
} finally {await browser?.close();await server.close();}
