/** 去重只影响有效几何；旧稿保留原层，性能测量走真实组装选择器。 */
import assert from 'node:assert/strict';
import {runtimeQA} from './qa/p13-parts-runtime.mjs';
import {report} from './qa/p13-text-harness.mjs';
const benchmarkOnly=process.argv.includes('--benchmark');
const result=await runtimeQA(page=>page.evaluate(benchmarkOnly=>{
 const q=window.qa,checks=[];
 const makeJob=()=>{
  const job=q.reset('sheet',{width:1200,height:800});let index=0;
  job.items=Array.from({length:30},(_,i)=>{
   const box=[0,0,1,1],texts=Array.from({length:i<10?4:3},()=>{const n=index++;return {id:'t'+n,confirmedText:'活动文字',sourceBox:[(n%10)*110,Math.floor(n/10)*60,100,40]};});
   const item={id:'p'+i,name:'部件'+i,selected:true,box,textMode:'editable',textConversion:{source:'sheet',sheetBox:box,sourceSize:job.sourceSize,baseSrc:'sheet',mode:'editable',texts,rendered:texts.map(text=>({text,src:'text-'+text.id,box:[0,0,.1,.05]}))},result:{src:'part-'+i,rawSrc:'part-'+i,width:1200,height:800,method:'redraw',alpha:{kind:'opaque'}}};
   item.result.inputFingerprint=q.rules.quickElementFingerprint(job,item);return item;
  });return job;
 };
 const sweep=job=>{const start=performance.now();let rows=0;for(const item of job.items)rows+=q.assembly.partsAssemblyTexts(job,item).length;return {ms:performance.now()-start,rows};};
 const base=makeJob(),cold=sweep(base),fresh=[],warm=[];
 for(let n=0;n<25;n++)fresh.push(sweep({...base}));for(let n=0;n<25;n++)warm.push(sweep(base));
 const stats=samples=>{const ms=samples.map(s=>s.ms).sort((a,b)=>a-b);return {minMs:ms[0],medianMs:ms[Math.floor(ms.length/2)],p95Ms:ms[Math.floor(ms.length*.95)],maxMs:ms.at(-1),rows:samples[0].rows};};
 const benchmark={parts:30,rows:100,fullPreviewCalls:30,cold,fresh:stats(fresh),sameJob:stats(warm)};
 if(benchmarkOnly)return {benchmark,checks};
 const check=(name,pass)=>checks.push({name,pass});
 const a={itemId:'a',textId:'a',box:[0,0,100,20],text:'活动文字'},b={...a,itemId:'b',textId:'b'};
 const malformed=[undefined,null,[0,0,0,20],[0,0,-1,20],[0,0,100,NaN],[0,0,Infinity,20],[NaN,0,100,20]];
 for(const box of malformed){const input=[a,{...b,box}];check('纯函数非法框保留：'+String(box),q.assembly.deduplicatePartTextRows(input)===input);}
 check('纯函数正常重复仍去除',q.assembly.deduplicatePartTextRows([a,b]).length===1);
 const pair=makeJob();pair.items=pair.items.slice(0,2);
 for(const item of pair.items){item.textConversion.texts=item.textConversion.texts.slice(0,1);item.textConversion.rendered=item.textConversion.rendered.slice(0,1);item.textConversion.texts[0].sourceBox=[0,0,100,20];item.result.inputFingerprint=q.rules.quickElementFingerprint(pair,item);}
 check('实际导出只保留顶层重复',pair.items.map(i=>q.assembly.partsAssemblyTexts(pair,i).length).join()==='0,1');
 const reversed={...pair,assembly:{order:['p1','p0']}};check('新 job 调序立即改变归属',reversed.items.map(i=>q.assembly.partsAssemblyTexts(reversed,i).length).join()==='1,0');
 const hidden={...pair,assembly:{hidden:['p1']}};check('新 job 隐藏保留两行',hidden.items.every(i=>q.assembly.partsAssemblyTexts(hidden,i).length===1));
 for(const kind of ['box','sourceBox','sourceSize','resultSize'])for(const value of (kind.endsWith('Size')?[undefined,null,[0,0,0,20],[0,0,-1,20],[0,0,100,NaN],[0,0,Infinity,20]]:malformed)){
  const j=structuredClone(pair),item=j.items[1];
  if(kind==='box'){item.box=value;item.textConversion.sheetBox=value;}
  if(kind==='sourceBox')item.textConversion.texts[0].sourceBox=value;
  if(kind==='sourceSize')item.textConversion.sourceSize={width:value?.[2],height:value?.[3]};
  if(kind==='resultSize'){item.textConversion.source='result';item.textConversion.baseSrc=item.result.src;item.textConversion.candidate={adopted:true,src:item.result.src};item.result.width=value?.[2];item.result.height=value?.[3];}
  item.result.inputFingerprint=q.rules.quickElementFingerprint(j,item);
  check('实际导出非法几何照常输出：'+kind+'/'+String(value),j.items.every(i=>q.assembly.partsAssemblyTexts(j,i)===i.textConversion.rendered));
 }
 const single=structuredClone(pair);single.items=single.items.slice(0,1);delete single.items[0].box;delete single.items[0].textConversion.sheetBox;single.items[0].result.inputFingerprint=q.rules.quickElementFingerprint(single,single.items[0]);
 check('单个带渲染文字部件直接返回原数组',q.assembly.partsAssemblyTexts(single,single.items[0])===single.items[0].textConversion.rendered);
 const mixed=structuredClone(pair);const invalid=structuredClone(mixed.items[1]);invalid.id='invalid';delete invalid.textConversion.texts[0].sourceBox;invalid.result.inputFingerprint=q.rules.quickElementFingerprint(mixed,invalid);mixed.items.push(invalid);
 check('有效行去重时仍保留无 sourceBox 的行',mixed.items.map(i=>q.assembly.partsAssemblyTexts(mixed,i).length).join()==='0,1,1');
 return {benchmark,checks};
},benchmarkOnly));
await report(benchmarkOnly?'text-dedup-before':'text-dedup',result);console.log(JSON.stringify(result,null,2));assert.ok(result.checks.every(c=>c.pass),'去重兼容性失败');
