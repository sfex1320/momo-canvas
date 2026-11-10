/** P17-A1：真实补行调用方的离线状态测试；仅替换 OCR、像素、字体及宿主 I/O。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-merge-text-caller");await mkdir(dir,{recursive:true});
const source=await readFile('src/core/partsText.ts','utf8'),names=new Map();
for(const match of source.matchAll(/(?:import|export)\s*\{([^}]+)\}\s*from\s*'([^']+)'/g)){
 const list=names.get(match[2])??new Set();for(const name of match[1].split(',').map(s=>s.trim()).filter(s=>s&&!s.startsWith('type ')))list.add(name);names.set(match[2],list);
}
const q=globalThis.mergeCallerQA={};
const canvas=()=>({width:400,height:240,getContext:()=>({drawImage(){},fillRect(){}}),toDataURL:()=> 'isolated-crop'});
globalThis.document={createElement:kind=>{assert.equal(kind,'canvas');return canvas();}};
const overrides={
 useBoard:{getState:()=>q.state,subscribe:()=>()=>{}},nodeMainImage:n=>n?.data.src,
 imageCanvas:async()=>canvas(),recognizePoster:async()=>q.rows,posterFonts:async()=>{if(q.fontFailure)throw Error('字体服务不可用');return [{family:'Arial',postScriptName:'Arial'}];},
 runPartsPixelTask:async task=>{if(task.type==='textColors')return task.texts.map(t=>({id:t.id,color:'#112233',candidates:[{color:'#112233'}]}));assert.equal(task.type,'textOnly');return {textOnly:false,residualRatio:.2};},
 fitPartText:async text=>({...text,fontSizePx:18}),autoMatchPartFonts:async item=>item,partTextJob:()=>({}),partTextState:item=>item.textConversion,
 quickElementsBusy:()=>false,beginTask:()=>new AbortController().signal,endTask(){},abortNode(){},
};
const bundle=await build({stdin:{contents:"export {recognizeSheetPartText} from './src/core/partsText';export {sheetTextsFromOcr} from './src/core/partsTextSheet';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'离线I/O',setup(b){
 b.onResolve({filter:/.*/},a=>a.importer.endsWith('partsText.ts')&&names.has(a.path)&&!['./partsTextSheet','./poster/ocr','./quickElementRules','./utils'].includes(a.path)?{path:a.path,namespace:'io'}:undefined);
 b.onLoad({filter:/.*/,namespace:'io'},a=>({contents:[...names.get(a.path)].map(name=>`export const ${name}=globalThis.mergeCallerQA.overrides[${JSON.stringify(name)}]??(()=>{throw Error('未授权调用：${name}')});`).join('\n'),loader:'js'}));
}}]});
q.overrides=overrides;
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const row=(text,x,w,y=20)=>({text,confidence:.99,polygon:[[x,y],[x+w,y],[x+w,y+20],[x,y+20]]}),full=row('填充：100%',10,200);
const checks=[],failures=[],measurements=[];
for(const kind of ['two','three','legacy','empty-ocr','fresh-id-collision','font-failure']){
 try{
  const pieces=kind==='legacy'||kind==='empty-ocr'?[full,full]:kind==='three'?[row('填充',10,60),row('：',70,20),row('100%',90,120)]:[row('填充：',10,80),row('100%',90,120)];
  const texts=pieces.map((r,n)=>({...api.sheetTextsFromOcr([r],{width:400,height:240},{restoreIgnored:true})[0],id:n?'text-'+(n+1):'kept',fontFamily:'Arial',fontPostScriptName:'Arial',fontManual:true,fontWeight:700,color:'#234567',colorManual:true,letterSpacingPx:1,confirmed:true,fontConfirmed:true}));
  const ignored={...row('保留Logo',250,40),confidence:.4,dismissed:true};
  const conversion={source:'sheet',baseSrc:'sheet',sourceSize:{width:400,height:240},sheetBox:[0,0,1,1],mode:'editable',texts,ignored:[ignored],colorCandidates:Object.fromEntries(texts.map(t=>[t.id,['#234567']])),rendered:texts.map(t=>({text:t,src:'cached',box:[0,0,1,1]})),mergeOcrPending:true};
  const item={id:'part',name:'合并件',box:[0,0,1,1],textMode:'editable',textConversion:conversion},job={id:'job',boardId:'board',sourceNodeId:'source',sourceSrc:'sheet',sourceSize:conversion.sourceSize,revision:1,items:[item]};
  q.state={activeId:'board',nodes:[{id:'source',data:{src:'sheet',quickElementJob:job}}],updateData(id,patch){assert.equal(id,'source');Object.assign(this.nodes[0].data,patch);}};
  q.rows=kind==='empty-ocr'?[]:kind==='fresh-id-collision'?[full,row('新行',280,60,100)]:[full];q.fontFailure=kind==='font-failure';
  const result=await api.recognizeSheetPartText(job,'part',true),after=result.items[0].textConversion;
  measurements.push({kind,before:texts.length,after:after.texts.length,ids:after.texts.map(t=>t.id),colorIds:Object.keys(after.colorCandidates??{})});
  assert.deepEqual(after.texts.map(t=>t.id),kind==='fresh-id-collision'?['kept','text-2-new']:['kept']);
  assert.equal(after.texts[0].rawText,'填充：100%');
  for(const key of ['fontFamily','fontPostScriptName','fontManual','fontWeight','color','colorManual','letterSpacingPx','confirmed','fontConfirmed'])assert.equal(after.texts[0][key],texts[0][key],key);
  assert.deepEqual(after.colorCandidates,kind==='fresh-id-collision'?{kept:['#234567'],'text-2-new':['#112233']}:{kept:['#234567']});
  assert.equal(after.rendered,undefined);assert.deepEqual(after.ignored,[ignored]);assert.equal(after.mergeOcrChecked,true);assert.equal(after.mergeOcrPending,undefined);
  assert.equal(q.state.nodes[0].data.quickElementJob,result);assert.equal(result.revision,2);
  if(q.fontFailure)assert.match(after.ocrError,/字体服务不可用/);
  checks.push(kind);console.log('通过：调用方 '+kind);
 }catch(error){failures.push({kind,error:error.stack});console.error('失败：调用方 '+kind+' '+error.message);}
}
await writeFile(join(dir,'merge-caller-results.json'),JSON.stringify({passed:checks.length,failed:failures.length,checks,failures,measurements},null,2));
delete globalThis.document;delete globalThis.mergeCallerQA;process.exitCode=failures.length?1:0;
