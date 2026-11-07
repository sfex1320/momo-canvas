/** P13-W5：派生文字 PNG 仅在内存，旧画布/分享包剥离，LRU 驱逐后可重算。 */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {realHarness,evidence} from './test-parts-perf-real-runtime.mjs';
const result={};let h;
try{
 h=await realHarness('rendered-cache');
 result.cache=await h.page.evaluate(async()=>{
  const q=window.realQA,c=q.item().textConversion;
  if(typeof q.partsText.cachePartTextRendered!=='function')throw Error('派生文字 PNG 尚未改为内存缓存');
  const layers=[{src:'data:image/png;base64,'+'x'.repeat(300000),text:c.texts[0],box:[0,0,.2,.1]}];
  const cached=q.partsText.cachePartTextRendered(c,layers);
  if(cached.rendered!==layers||Object.keys(cached).includes('rendered')||JSON.stringify(cached).includes('rendered'))throw Error('文字 PNG 读口或 JSON 剥离失败');
  const old={nodes:[{data:{quickElementJob:{items:[{textConversion:{...c,rendered:layers}}]}}}]};
  const saved=await q.blobs.externalizeBoards(old),loaded=await q.blobs.hydrateBoards(old),shared=await q.blobs.externalizeToMap(old,new Map()),imported=await q.blobs.hydrateFromMap(old,{});
  for(const value of [saved,loaded,shared,imported])if(value.nodes[0].data.quickElementJob.items[0].textConversion.rendered!==undefined)throw Error('画布或分享包仍保留旧渲染 PNG');
  if(old.nodes[0].data.quickElementJob.items[0].textConversion.rendered!==layers)throw Error('剥离修改了原数据或撤销快照');
  for(let i=0;i<130;i++)q.partsText.cachePartTextRendered(c,layers);
  const evicted=cached.rendered===undefined;
  const recomputed=q.partsText.cachePartTextRendered(c,layers);
  return {evicted,recomputed:recomputed.rendered===layers,jsonClean:!JSON.stringify(recomputed).includes('rendered'),oldUnchanged:true};
 });
 assert.deepEqual(result.cache,{evicted:true,recomputed:true,jsonClean:true,oldUnchanged:true});assert.deepEqual(h.errors,[]);
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{await h?.close();await writeFile(join(evidence,'rendered-cache.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));}
