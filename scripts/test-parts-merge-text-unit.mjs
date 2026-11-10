/** P17-A1：离线核验合并补行，不调用 OCR、模型或原生宿主。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-merge-text-unit");await mkdir(dir,{recursive:true});
const bundle=await build({stdin:{contents:"export * from './src/core/partsTextSheet';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const q=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const text=(id,rawText,x=10,w=100,extra={})=>({...q.sheetTextsFromOcr([{text:rawText,confidence:.99,polygon:[[x,20],[x+w,20],[x+w,40],[x,40]]}],{width:400,height:240},{restoreIgnored:true})[0],id,...extra});
const full=text('incoming','填充：100%',10,200),left=text('left','填充：',10,80),right=text('right','100%',90,120);
const checks=[],failures=[],measurements={};
const ok=(name,fn)=>{try{fn();checks.push(name);console.log('通过：'+name);}catch(error){failures.push({name,error:error.stack});console.error('失败：'+name+' '+error.message);}};
const ids=rows=>rows.map(t=>t.id);
ok('两段只生成一条完整行，按原顺序承接首个ID并返回被吸收ID',()=>{
 const result=q.supplementPartTextLines([left,right],[full]);
 measurements.twoSegments={texts:result.texts.map(t=>t.rawText),ids:ids(result.texts),removed:[...result.removed??[]]};
 assert.deepEqual(ids(result.texts),['left']);assert.equal(result.texts[0].rawText,'填充：100%');
 assert.deepEqual([...result.removed],['right']);assert.deepEqual([...result.refit],['left']);assert.deepEqual(result.fresh,[]);
 assert.deepEqual(result.texts[0].sourceBox,[10,20,200,20]);
});
ok('三段只保留第一条旧行，不重复拟合已吸收ID',()=>{
 const result=q.supplementPartTextLines([text('first','填充',10,60),text('second','：',70,20),right],[full]);
 assert.deepEqual(ids(result.texts),['first']);assert.deepEqual([...result.removed],['second','right']);assert.deepEqual([...result.refit],['first']);
});
ok('承接行完整保留字体、颜色、字距、校对和手工标记',()=>{
 const style={fontFamily:'Arial',fontPostScriptName:'Arial',fontWeight:700,fontStyle:'italic',fontManual:true,color:'#234567',colorManual:true,letterSpacingPx:1.5,align:'center',confirmed:true,fontConfirmed:true,partsFontNotice:'人工保留'};
 const result=q.supplementPartTextLines([{...left,...style},right],[full]);
 for(const [key,value] of Object.entries(style))assert.deepEqual(result.texts[0][key],value,key);
});
ok('改过文案的首行保持原对象，其余未改片段可承接完整行',()=>{
 const edited={...left,confirmedText:'人工新文案'},result=q.supplementPartTextLines([edited,right],[full]);
 assert.equal(result.texts[0],edited);assert.deepEqual(ids(result.texts),['left','right']);assert.equal(result.texts[1].rawText,'填充：100%');assert.deepEqual([...result.removed],[]);
});
ok('改过文案的后续行不被吸收',()=>{
 const edited={...right,confirmedText:'80%'},result=q.supplementPartTextLines([left,edited],[full]);
 assert.deepEqual(ids(result.texts),['left','right']);assert.equal(result.texts[1],edited);assert.deepEqual([...result.removed],[]);
});
ok('覆盖但无关的旧行不被吸收或改写',()=>{
 const unrelated=text('other','材质：棉',30,80),result=q.supplementPartTextLines([unrelated,left,right],[full]);
 assert.deepEqual(ids(result.texts),['other','left']);assert.equal(result.texts[0],unrelated);assert.deepEqual([...result.removed],['right']);
});
ok('旧文案包含新文案但不属于完整新行时不吸收、不截短',()=>{
 const other=text('other','填充：100% 聚酯纤维',30,80),result=q.supplementPartTextLines([left,other,right],[full]);
 assert.deepEqual(ids(result.texts),['left','other']);assert.equal(result.texts[1],other);
});
ok('旧稿两条完全重复行在相同大小OCR下收敛，无需扩展门槛',()=>{
 const a={...full,id:'legacy-a'},b={...full,id:'legacy-b'},result=q.supplementPartTextLines([a,b],[full]);
 measurements.legacyDuplicates={before:2,after:result.texts.length,removed:[...result.removed??[]]};
 assert.deepEqual(ids(result.texts),['legacy-a']);assert.equal(result.texts[0],a);assert.deepEqual([...result.removed],['legacy-b']);assert.deepEqual([...result.refit],[]);
});
ok('旧稿三条重复行即使本轮无OCR命中仍收敛',()=>{
 const result=q.supplementPartTextLines(['a','b','c'].map(id=>({...full,id})),[]);
 assert.deepEqual(ids(result.texts),['a']);assert.deepEqual([...result.removed],['b','c']);
});
ok('旧重复行中的人工文案不清除',()=>{
 const edited={...full,id:'edited',confirmedText:'填充：80%'},result=q.supplementPartTextLines([{...full,id:'a'},edited,{...full,id:'b'}],[]);
 assert.deepEqual(ids(result.texts),['a','edited']);assert.equal(result.texts[1],edited);assert.deepEqual([...result.removed],['b']);
});
ok('同文但位置不同的真实文字行保持两条',()=>{
 const a={...full,id:'a'},b=text('b','填充：100%',110,200),result=q.supplementPartTextLines([a,b],[]);
 assert.deepEqual(result.texts,[a,b]);assert.deepEqual([...result.removed],[]);
});
ok('再次补同一行不增加条数、不产生已吸收ID的refit',()=>{
 const first=q.supplementPartTextLines([left,right],[full]),second=q.supplementPartTextLines(first.texts,[full,full]);
 assert.deepEqual(second.texts,first.texts);assert.deepEqual(second.fresh,[]);assert.deepEqual([...second.removed],[]);assert.deepEqual([...second.refit],[]);
});
ok('已有完整行与截断片段仍只保留原顺序第一条',()=>{
 for(const rows of [[{...full,id:'complete'},right],[left,{...full,id:'complete'}]]){
  const result=q.supplementPartTextLines(rows,[full]);assert.deepEqual(ids(result.texts),[rows[0].id]);assert.equal(result.texts[0].rawText,'填充：100%');assert.deepEqual([...result.removed],[rows[1].id]);
 }
});
ok('多轮扩展后refit仅指向最终保留行',()=>{
 const result=q.supplementPartTextLines([left,right],[text('partial','100%',90,125),full]);
 assert.deepEqual(ids(result.texts),['left']);assert.deepEqual([...result.refit],['left']);assert.deepEqual([...result.removed],['right']);
});
ok('单行面积恰在扩展门槛时几何与对象保持原样',()=>{
 const old=text('old','填充：100%',10,100),result=q.supplementPartTextLines([old],[text('in','填充：100%',10,115)]);
 assert.equal(result.texts[0],old);assert.deepEqual([...result.refit],[]);
});
ok('完全未覆盖的新文字仍进入fresh，被覆盖的人工文案不重复追加',()=>{
 const edited={...left,confirmedText:'人工文案'},fresh=text('new','新行',280,60),result=q.supplementPartTextLines([edited],[full,fresh]);
 assert.deepEqual(result.texts,[edited]);assert.deepEqual(result.fresh,[fresh]);
});
ok('输入旧行与新行均不被原地修改',()=>{
 const previous=[left,right],incoming=[full],before=JSON.stringify({previous,incoming});q.supplementPartTextLines(previous,incoming);assert.equal(JSON.stringify({previous,incoming}),before);
});
ok('ignored与dismissed仍沿用原有保护规则',()=>{
 const ignored=[{text:'噪声',confidence:.4,polygon:left.sourcePolygon},{text:'保留Logo',confidence:.4,polygon:right.sourcePolygon,dismissed:true},{text:'保留字',confidence:.99,polygon:left.sourcePolygon}];
 assert.deepEqual(q.mergedPartIgnoredText(ignored,[full]),ignored.slice(1));
});
await writeFile(join(dir,'merge-unit-results.json'),JSON.stringify({passed:checks.length,failed:failures.length,checks,failures,measurements},null,2));
process.exitCode=failures.length?1:0;
