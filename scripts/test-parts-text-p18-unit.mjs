/** P18-W7：纯离线规则，不调用真实字体枚举、OCR、LaMa 或绘画模型。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-text-p18-unit");await mkdir(dir,{recursive:true});
const b=await build({stdin:{contents:"export * from './src/core/partsFontMatch';export * from './src/core/partsTextSheet';export * from './src/core/partsTextRepair';export {quickElementFingerprint} from './src/core/quickElementRules';export {textData} from './src/core/poster/export';export {partSvgText} from './src/core/partsSvgText';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const q=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const checks=[],failures=[],measurements={};
const check=(name,fn)=>{try{fn();checks.push(name);console.log('通过：'+name);}catch(e){failures.push({name,error:e.stack});console.error('失败：'+name+' '+e.message);}};
const font=(weight)=>({postScriptName:'QA-Sans-'+weight,family:'Noto Sans SC',label:'QA '+weight,weight});
check('第二阶段补入本机已登记的中粗字重，不合成未登记的face',()=>{
 const fonts=[400,500,600,700].map(font),result=q.partFontWeightCandidates(fonts,[fonts[0],fonts[3]]);
 assert.deepEqual(result.map(f=>f.weight).sort(),[400,500,600,700]);assert.ok(result.every(f=>fonts.includes(f)));
 assert.deepEqual(q.partFontWeightCandidates([fonts[0]],[fonts[0]]),[fonts[0]]);
});
const ink=(stroke,inverse=false,scale=1)=>{const w=100*scale,h=44*scale,p=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const xx=x/scale,yy=y/scale,hit=yy>=8&&yy<36&&[14,40,66].some(l=>xx>=l&&xx<l+stroke)||yy>=8&&yy<8+stroke&&xx>=14&&xx<66+stroke;
 const c=hit?(inverse?240:15):(inverse?15:240);p.set([c,c,c,255],(y*w+x)*4);
 }return q.partFontInkFeatures(p,w,h);};
check('合成粗细墨迹的笔画宽度特征区分粗细，粗稿匹配粗字重',()=>{
 const thin=ink(2),bold=ink(5),medium=ink(4);measurements.stroke={thin,bold,medium};
 assert.ok(bold.strokeWidth>thin.strokeWidth*1.8);assert.equal(q.partFontStrokeDistance(bold,bold),0);
 assert.ok(q.partFontStrokeDistance(bold,medium)<q.partFontStrokeDistance(bold,thin));
});
check('笔画特征对深底浅字和等比尺寸稳定',()=>{
 const a=ink(4),b=ink(4,true),c=ink(4,false,2);assert.equal(q.partFontStrokeDistance(a,b),0);assert.ok(q.partFontStrokeDistance(a,c)<.06);
});
check('空白墨迹不提供字重证据',()=>assert.equal(q.partFontInkFeatures(new Uint8ClampedArray(100*40*4).fill(255),100,40).hasInk,false));
check('书写字体粗细变化不误用为匀线宽字重证据',()=>{
 assert.equal(q.partFontWeightComparable(font(600),true),true);assert.equal(q.partFontWeightComparable({family:'KaiTi',postScriptName:'KaiTi',label:'楷体'},true),false);
});
const text=(id,copy,extra={})=>({...q.sheetTextsFromOcr([{text:copy,confidence:.94,polygon:[[20,20],[180,20],[180,40],[20,40]]}],{width:400,height:240})[0],id,partsOcrOrigin:'sheet',...extra});
const old=text('old','春日菜单'),next=text('new','春日莱单',{partsOcrOrigin:'merged',confidence:.95});
check('PSD/TIF原生字数据保留具体中粗face，SVG/PDF声明相同字重',()=>{
 const t={...old,fontPostScriptName:'QA-Sans-SemiBold',fontFamily:'QA Sans',fontWeight:600};
 assert.equal(q.textData(t).style.font.name,'QA-Sans-SemiBold');assert.match(q.partSvgText(t),/font-weight="600"/);
});
const supplement=(a=old,b=next)=>q.supplementPartTextLines([a],[b]).texts[0];
check('同位少数字符不同且置信度接近，保留整图文案并记录两份结果',()=>{
 const t=supplement();assert.equal(t.confirmedText,old.confirmedText);assert.equal(t.partsOcrConflict.selected,'previous');assert.equal(t.partsOcrConflict.incoming.rawText,next.rawText);
});
check('人工改过文案始终保留，即使新OCR置信度更高',()=>{
 const t=supplement({...old,confirmedText:'春日茶单'}, {...next,confidence:1});assert.equal(t.confirmedText,'春日茶单');assert.equal(t.partsOcrConflict.reason,'manual');
});
check('校对但未改字也保护，自动confirmed不当作人工标记',()=>{
 const t=supplement({...old,textManual:true}, {...next,confidence:1});assert.equal(t.confirmedText,old.confirmedText);assert.equal(t.partsOcrConflict.reason,'manual');
 const auto=supplement({...old,confirmed:true,confidence:.7},{...next,confidence:.99});assert.equal(auto.rawText,next.rawText);
});
check('新行置信度明显更高且不贴裁片边缘时采用新文案',()=>{
 const t=supplement({...old,confidence:.7},{...next,confidence:.98});assert.equal(t.rawText,next.rawText);assert.equal(t.id,old.id);assert.equal(t.partsOcrConflict.reason,'confidence');
});
check('旧置信度高或新置信度未知时保留旧文案',()=>{
 assert.equal(supplement({...old,confidence:.99},{...next,confidence:.7}).rawText,old.rawText);
 assert.equal(supplement(old,{...next,confidence:null}).rawText,old.rawText);
});
check('裁切风险优先于小幅置信度提升',()=>{
 const t=supplement({...old,confidence:.8},{...next,confidence:1,partsOcrClipped:true});assert.equal(t.rawText,old.rawText);assert.equal(t.partsOcrConflict.reason,'crop-edge');
});
check('旧行贴裁切边缘而新行完整时优先新行',()=>assert.equal(supplement({...old,partsOcrClipped:true},{...next,confidence:.9}).rawText,next.rawText));
check('裁片与合并整图的置信度接近时，优先整图上下文且可恢复裁片文案',()=>{
 const t=supplement({...old,partsOcrOrigin:'part'},{...next,partsOcrOrigin:'sheet'});assert.equal(t.rawText,next.rawText);assert.equal(t.partsOcrConflict.reason,'context');assert.equal(q.useAlternatePartOcrReading(t).rawText,old.rawText);
});
check('不同位置、基线或不同文案不误记为同一行的冲突',()=>{
 for(const n of [{...next,sourceBox:[120,20,160,20]},{...next,sourceBox:[20,28,160,20]},text('other','完全无关')])assert.equal(supplement(old,n).partsOcrConflict,undefined);
});
check('可一键切换另一份OCR，并成为人工选择，往返保留原几何',()=>{
 const t=supplement(),switched=q.useAlternatePartOcrReading(t),back=q.useAlternatePartOcrReading(switched);assert.equal(switched.confirmedText,next.rawText);assert.equal(switched.textManual,true);assert.equal(back.confirmedText,old.rawText);assert.deepEqual(back.sourceBox,old.sourceBox);
});
check('包含关系仍按P17补完整行、吸收其他片段、保留样式',()=>{
 const a=text('a','填充：',{sourceBox:[20,20,50,20],fontWeight:600}),b=text('b','100%',{sourceBox:[70,20,100,20]}),full=text('full','填充：100%');
 const r=q.supplementPartTextLines([a,b],[full]);assert.equal(r.texts.length,1);assert.equal(r.texts[0].rawText,'填充：100%');assert.equal(r.texts[0].fontWeight,600);assert.deepEqual([...r.removed],['b']);
});
check('只用本地时大残字和模糊都不走模型，候选进入审阅',()=>{
 for(const [coverage,blur]of [[.2,false],[.02,true],[.2,true]]){const p=q.partTextRepairPlan('local',coverage,blur,true);assert.equal(p.local,true);assert.equal(p.model,false);assert.equal(p.review,true);}
});
check('默认自动：4%以内本地，超过4%或模糊走同模型',()=>{
 assert.equal(q.partTextRepairPlan(undefined,.04,false,true).model,false);assert.equal(q.partTextRepairPlan('auto',.041,false,true).model,true);assert.equal(q.partTextRepairPlan('auto',.02,true,true).model,true);
 assert.equal(q.partTextRepairPlan('auto',.2,false,false).local,true);
});
check('作业补救策略不进入重绘指纹',()=>{
 const item={name:'件',box:[0,0,1,1],textMode:'editable'},job={sourceSrc:'src',sourceSize:{width:400,height:240},requirements:'',config:{}};
 assert.equal(q.quickElementFingerprint(job,item),q.quickElementFingerprint({...job,textRepairPolicy:'local'},item));
});
await writeFile(join(dir,'p18-unit.json'),JSON.stringify({passed:checks.length,failed:failures.length,checks,failures,measurements},null,2));process.exitCode=failures.length?1:0;
