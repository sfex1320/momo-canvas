import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
process.env.MOMO_QA_CACHE??=resolve('work/build-cache/p13-textq');process.env.MOMO_QA_EVIDENCE??=resolve('docs/qa/p13/p13-textq');
const {runtimeQA}=await import('./qa/p13-parts-runtime.mjs'),{report}=await import('./qa/p13-text-harness.mjs');
const dir='work/build-cache/parts-fixtures/p13-multisample-rows',samples=[];for(const f of await readdir(dir))if(f.endsWith('.json'))samples.push(JSON.parse(await readFile(dir+'/'+f,'utf8')));
const result=await runtimeQA(page=>page.evaluate(samples=>{
 const q=window.qa,checks=[],check=(name,pass,details)=>checks.push({name,pass,details});
 const rows=['🎉','-','… • + =','￥','$','€','１２３','中文','café','Ω'].map((text,i)=>({text,confidence:i===1?.68:.99,polygon:[[i*60,0],[i*60+20,0],[i*60+20,20],[i*60,20]]}));
 const ignored=[],texts=q.sheet.sheetTextsFromOcr(rows,{width:700,height:100},{ignored});
 check('符号和表情自动 ignored，Unicode 字母/数字/货币保留',ignored.length===3&&texts.length===7,{ignored:ignored.map(r=>r.text),texts:texts.map(r=>r.confirmedText)});
 check('手动恢复仍可采用符号行',q.sheet.sheetTextsFromOcr(ignored,{width:700,height:100},{restoreIgnored:true}).length===3);
 if(q.assembly.deduplicatePartTextRows){
  const counts=[];
  for(const sample of samples){const input=sample.items.flatMap(item=>sample.rows.filter(r=>r.itemId===item.id).map(r=>({itemId:r.itemId,textId:String(r.index),box:r.box,text:r.text,index:r.index})));
   const out=q.assembly.deduplicatePartTextRows(input);counts.push({sample:sample.id,before:input.length,after:out.length,removed:input.filter(r=>!out.some(v=>v.itemId===r.itemId&&v.textId===r.textId)).map(r=>({index:r.index,text:r.text})),kept:out.map(r=>({itemId:r.itemId,textId:r.textId,text:r.text}))});}
  check('真实 complex-41 四组跨部件重复去除',counts.find(c=>c.sample==='complex-41').before-counts.find(c=>c.sample==='complex-41').after===4,counts);
  const partial=samples.find(s=>s.id==='complex-44').rows,pa=partial[0].box,pb=partial[2].box,coverage=Math.max(0,Math.min(pa[0]+pa[2],pb[0]+pb[2])-Math.max(pa[0],pb[0]))*Math.max(0,Math.min(pa[1]+pa[3],pb[1]+pb[3])-Math.max(pa[1],pb[1]))/Math.min(pa[2]*pa[3],pb[2]*pb[3]);
  check('真实 complex-44 交叠仅44.19%，严格遵守70%门槛',coverage<.7&&counts.find(c=>c.sample==='complex-44').after===18,{coverage,unresolved:'二余路线·随心出发 / 随心出发 未达到指定几何门槛'});
  const a={itemId:'a',textId:'outer',box:[0,0,100,20],text:'Ａ B',index:0},b={itemId:'b',textId:'inner',box:[5,0,100,20],text:'aB',index:1};
  const dedup=q.assembly.deduplicatePartTextRows;
  check('规范化等长取最上层，调序立即改归属，70%边界不变',dedup([a,b])[0]===b&&dedup([b,a])[0]===a&&dedup([a,{...b,box:[30,0,100,20]}]).length===1&&dedup([a,{...b,box:[31,0,100,20]}]).length===2);
  const content={...a,text:'满199包邮'},owner={...b,text:'199包邮'},moved=dedup([content,owner]);
  check('最长内容移到最上层的部件与文字ID，内容坐标保留',moved.length===1&&moved[0].itemId===owner.itemId&&moved[0].textId===owner.textId&&moved[0].text===content.text&&moved[0].box===content.box&&dedup([owner,content])[0]===content,moved);
  const hiddenOwner=[content,{...owner,hidden:true}],hiddenContent=[{...content,hidden:true},owner];
  check('隐藏行不参与比较且原样输出，取消隐藏恢复去重',dedup(hiddenOwner)===hiddenOwner&&dedup(hiddenContent)===hiddenContent&&dedup([content,owner]).length===1);
  const separate=[a,{...b,box:[200,0,100,20]}],changed=[a,{...b,text:'不同文字'}],samePart=[a,{...b,itemId:'a'}];
  check('无重叠原数组不变，同部件和不相符文字不去重',dedup(separate)===separate&&dedup(changed)===changed&&dedup(samePart)===samePart);
 }else check('真实跨部件重复行去除',false,'缺少共用纯函数');
 const font=family=>({family,postScriptName:family.replaceAll(' ',''),label:family}),fontq=q.fontTools;
 check('全角￥按中文兜底，Times 不可用先试标准字体',fontq.partFontFallback('￥699',[font('851CHIKARA'),font('Arial'),font('SimSun')],()=>true)?.family==='SimSun'&&fontq.partFontFallback('SALE',[font('851CHIKARA'),font('Arial')],()=>true)?.family==='Arial');
 if(fontq.selectPartFontMatch){
  const cases=samples.flatMap(s=>s.rows.filter(r=>r.font&&/ZCOOL|zcool/i.test(r.font.family)).map(r=>({sample:s.id,text:r.text,font:r.font})));
  const rejected=cases.map(r=>({...r,accepted:!!fontq.selectPartFontMatch([{font:font(r.font.family),distance:r.font.distance,rawDistance:r.font.distance}],1.5)}));
  check('记录的装饰误选不能靠相对规则入选',rejected.every(r=>r.accepted===(r.font.distance<=.73)),rejected);
  const decorative={font:font('ZCOOL KuaiLe'),distance:.64,rawDistance:.76},standard={font:font('Noto Sans SC'),distance:.78,rawDistance:.92};
  check('跳过装饰首项继续普通候选；装饰绝对命中保留',fontq.selectPartFontMatch([decorative,standard],1.1)===standard&&fontq.selectPartFontMatch([{...decorative,distance:.5,rawDistance:.6}],1.1)?.font===decorative.font);
 }else check('装饰字体相对阈值与继续候选',false,'缺少共用选择函数');
 return {checks};
},samples));
await report('text-quality',result);for(const c of result.checks)console.log(`${c.pass?'通过':'失败'}：${c.name}${c.pass?'':' '+JSON.stringify(c.details??'')}`);assert.ok(result.checks.every(c=>c.pass),'质量回归失败，见 text-quality.json');
