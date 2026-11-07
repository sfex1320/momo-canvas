import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {browserQA,fixtureRoot,fixture,realJob,report} from './qa/p13-text-harness.mjs';
const fonts=JSON.parse(await readFile(fixtureRoot+'/production-fonts.json','utf8')),job=await realJob(),src=await fixture('real-20261106/assets/blob-68007130e305.png');
const result=await browserQA(`import * as q from './src/core/partsFontMatch';window.qa=q;`,page=>page.evaluate(async({fonts,job,src})=>{
 const q=window.qa,pools=['2027','Together Always'].map(text=>({text,fonts:q.partFontCandidates(text,fonts,()=>true).map(f=>f.family)}));
 if(pools.some(p=>p.fonts.some(n=>/Arabic|Armenian|Hebrew|Georgian|Thai|Devanagari/i.test(n))))return {pools,rows:[]};
 const rows=[];for(const item of job.items){const converted=await q.autoMatchPartFonts({...item,textConversion:{...item.textConversion,texts:item.textConversion.texts.map(t=>({...t,fontPostScriptName:'',fontFamily:''}))}},{sourceSrc:src,sourceSize:job.sourceSize,outputSize:job.sourceSize},fonts);for(const t of converted.textConversion.texts)rows.push({part:item.name,text:t.confirmedText,box:t.sourceBox,font:t.fontFamily,postScriptName:t.fontPostScriptName,notice:t.partsFontNotice});}
 return {count:fonts.length,excluded:fonts.filter(f=>!q.partFontLatinEligible(f)).length,pools,rows};
},{fonts,job,src}));
await report('font-latin',result);
for(const p of result.pools)assert.ok(!p.fonts.some(n=>/Arabic|Armenian|Hebrew|Georgian|Thai|Devanagari/i.test(n)),JSON.stringify(p));
assert.equal(result.rows.length,14);for(const r of result.rows){assert.ok(r.postScriptName);if(/^[\x20-\x7e]+$/.test(r.text))assert.ok(!/Arabic|Armenian|Hebrew|Georgian|CJK| SC| TC| JP| KR/i.test(r.font),JSON.stringify(r));console.log(`${r.text} → ${r.font} (${r.postScriptName})`);}
console.log(`产品字体 ${result.count}，拉丁脚本规则排除 ${result.excluded} 项`);
