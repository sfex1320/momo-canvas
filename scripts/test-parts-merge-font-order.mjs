/** 合并补 OCR 与空字体自动补全共用 quick-elements 任务，前者完成前不能抢占。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const qa=globalThis.mergeFontQA={effects:[],calls:[],ref:{current:''}};
const stubs={react:'export const useRef=()=>globalThis.mergeFontQA.ref;export const useEffect=f=>globalThis.mergeFontQA.effects.push(f);',
 '../../../core/partsText':'export const partTextState=i=>i.textConversion;export const refreshPartText=async(j,ids)=>{globalThis.mergeFontQA.calls.push(ids);return j;};',
 '../../../core/quickElements':'export const quickElementsBusy=()=>false;',
 '../../../core/imageKey':'export const imageFingerprint=s=>s;'};
const bundle=await build({entryPoints:['src/modules/canvas/parts/useEmptyPartTextFonts.ts'],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'Hook 调度边界',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});
const {useEmptyPartTextFonts:hook}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
let pending;const run=async job=>{hook(job,false,fn=>{pending=fn();});for(const effect of qa.effects.splice(0))effect();await pending;};
const item={id:'merged',textMode:'editable',textConversion:{source:'sheet',texts:[{id:'t',confirmedText:'原件文字'}],mergeOcrPending:true}},job={id:'merge-job',sourceSrc:'sheet',items:[item]};
await run(job);assert.deepEqual(qa.calls,[],'补行未开始前空字体任务不得先占用同一任务 ID');
await run({...job,items:[item,{id:'other',textMode:'editable',textConversion:{source:'sheet',texts:[{id:'other-text',confirmedText:'其他件'}]}}]});assert.deepEqual(qa.calls,[],'其他件空字体也须等待本稿所有合并 OCR，不能抢占同一任务 ID');
await run({...job,items:[{...item,textConversion:{...item.textConversion,mergeOcrPending:undefined}}]});assert.deepEqual(qa.calls,[['merged']],'补行完成后继续补空字体');
await run(job);assert.equal(qa.calls.length,1);delete globalThis.mergeFontQA;console.log('合并 OCR 优先、完成后空字体补全、重复渲染不重跑：通过');
