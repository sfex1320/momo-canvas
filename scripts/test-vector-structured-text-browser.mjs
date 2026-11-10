/** P18-W10 固定 OCR、真实浏览器/Worker 与截图，无真实 Python/模型。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {startTextHarness} from './qa/p18-vector-text-harness.mjs';
const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w10/browser-test'),evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-structured-text-browser");
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=cache;await fs.mkdir(cache,{recursive:true});
const autumn=JSON.parse(await fs.readFile('work/build-cache/parts-fixtures/p13-multisample-rows/autumn.json','utf8'));
const fixtures=[{name:'autumn',path:autumn.path,rows:autumn.rows.map(({text,confidence,polygon})=>({text,confidence,polygon}))}];
try{fixtures.push(...JSON.parse(await fs.readFile('scripts/fixtures/p18-vector-text-ocr.json','utf8')));}catch(e){if(e.code!=='ENOENT')throw e;}
const {prepareQihangTextFixture}=await import('./qa/p18-vector-text-fixtures.mjs');fixtures.push(await prepareQihangTextFixture(cache));
const fonts=JSON.parse(await fs.readFile('work/build-cache/parts-fixtures/production-fonts.json','utf8')).filter(f=>/^(Arial|SimSun|Microsoft YaHei|ChillLongCangKaiShu)$/i.test(f.family)).slice(0,16);
const report={fixedOcr:true,realOcr:false,realLama:false,paidRequests:0,fixtures:[],checks:[],errors:[]};let h,pdfRequest;
try{
 h=await startTextHarness({cache,evidence,port:Number(process.env.MOMO_QA_PORT??1722),handle:async({cmd,args,fixture})=>{
 if(cmd==='qa_exists')return !args.path.includes('big-lama.pt');
 if(cmd==='poster_cancel')return null;
 if(cmd==='poster_local'){if(args.operation==='fonts')return {fonts};if(args.operation==='ocr')return {texts:fixtures.find(f=>f.name===fixture)?.rows??[]};if(args.operation==='inpaint_lama')throw Error('固定夹具：模拟 LaMa 不可用');throw Error('未授权操作 '+args.operation);}
 if(cmd==='parts_vector_pdf'){pdfRequest=args;assert.equal(args.allowLiveText,true);assert.match(args.svg,/<text /);return {};}
 throw Error('隔离验收拒绝宿主命令 '+cmd);
 }});
 for(const f of fixtures.filter(f=>!process.env.MOMO_QA_FIXTURE||f.name===process.env.MOMO_QA_FIXTURE)){
 console.log('固定 OCR',f.name);
 const dims=await h.evaluate('window.p18Api.setFixture('+JSON.stringify({name:f.name,base64:(await fs.readFile(f.path)).toString('base64')})+')');
 await h.waitFor('!!window.p18Source && !document.querySelector("[data-vr-text-environment]")?.textContent.includes("正在检查")');
 assert.equal((await h.evaluate('window.p18Api.structuredTextAvailability()')).ready,true);
 await h.evaluate('document.querySelector("[data-vr-native-text] button").click()');
 await h.evaluate('Array.from(document.querySelectorAll("button")).find(e=>e.textContent.includes("换成真字体")&&!e.disabled).click()');
 await h.waitFor('!!window.p18Config.textDraft && !window.p18Busy',240000);
 const draft=await h.evaluate('window.p18Config.textDraft');assert.equal(draft.rows.length,f.rows.length);assert.equal(draft.selectedIds.length,draft.rows.length);
 await h.evaluate('document.querySelector("[data-vr-text-rows] input[aria-label^=\\"替换文字\\"]").click()');
 await h.waitFor('window.p18Config.textDraft.selectedIds.length===window.p18Config.textDraft.rows.length-1');
 await h.evaluate('document.querySelector("[data-vr-text-rows] input[aria-label^=\\"替换文字\\"]").click()');
 await h.waitFor('window.p18Config.textDraft.selectedIds.length===window.p18Config.textDraft.rows.length');
 const trace=await h.evaluate('window.p18Api.run("trace")'),font=await h.evaluate('window.p18Api.run("font")');
 assert.equal((font.svg.match(/<text /g)??[]).length,draft.rows.length);assert.equal(font.structured.textLayer.removalMethod,'background-fill');
 for(const [mode,r] of [['trace',trace],['font',font]]){await fs.writeFile(path.join(cache,f.name+'-'+mode+'.svg'),r.svg);await fs.writeFile(path.join(cache,f.name+'-'+mode+'.png'),Buffer.from(r.png,'base64'));}
 await h.evaluate('window.p18Api.showComparison()');await h.waitFor('!!document.querySelector("[data-vr-native-text-status]")');await h.screenshot(f.name+'-compare.png');
 const masks=await h.evaluate('(async()=>{const a=window.p18Api,t=window.p18Config.textDraft.rows[0],row={...t,id:"mask-a",sourceBox:[10,10,30,20],sourcePolygon:[[10,10],[40,10],[40,30],[10,30]],fontSizePx:16,transform:[1,0,0,1,10,10]},layer={recognized:2,rows:[row],protected:[{text:"保护",confidence:.99,polygon:[[30,12],[60,12],[60,32],[30,32]]}],removalMethod:"none",guard:"graphics-only"},m=await a.structuredTextRemovalMask(96,64,layer),p=m.getContext("2d").getImageData(0,0,96,64).data,before=window.p18Pixels.rgba.slice(),fallback=await a.prepareStructuredTextInput(window.p18Pixels,window.p18Source.src,a.selectedStructuredText(window.p18Config.textDraft),new AbortController().signal,{ready:true,lamaReady:true,fonts:[],message:"模拟不可用"});return {selected:p[(20*96+15)*4],protected:p[(20*96+35)*4],fallback:fallback.layer.removalMethod,note:fallback.layer.note,sourceUnchanged:before.every((v,i)=>v===window.p18Pixels.rgba[i])};})()');
 assert.equal(masks.selected,255);assert.equal(masks.protected,0);assert.equal(masks.fallback,'background-fill');assert.ok(masks.sourceUnchanged);assert.match(masks.note,/LaMa/);
 await h.evaluate('(async()=>{const r=window.p18_font,s=window.p18Source;return window.p18Api.exportStructuredPdf({id:"export",engine:"structured-redraw",svg:r.svg,structured:r.structured,width:s.width,height:s.height},()=>{});})()');assert.ok(pdfRequest?.allowLiveText);
 report.fixtures.push({name:f.name,path:f.path,dims,rows:draft.rows,method:font.structured.textLayer.removalMethod,traceMs:trace.ms,fontMs:font.ms,traceAnchors:trace.structured.metrics.anchors,fontAnchors:font.structured.metrics.anchors,masks});console.log('PASS',f.name,draft.rows.length+' 行');
 }
 for(const theme of ['light','dark','black']){await h.evaluate('document.documentElement.dataset.theme='+JSON.stringify(theme));await h.screenshot('controls-'+theme+'.png');}
 await h.screenshot('controls-narrow.png',520,960);
 await h.evaluate('window.p18Api.showPanel()');await h.waitFor('!!document.querySelector("[data-vr-native-text-status]")');
 await h.evaluate("Array.from(document.querySelectorAll(\"button\")).find(b=>b.textContent.trim()===\"矢量\")?.click()");
for(const theme of ['light','dark','black']){await h.evaluate('document.documentElement.dataset.theme='+JSON.stringify(theme));await h.screenshot('panel-'+theme+'.png');}await h.screenshot('panel-narrow.png',760,980);
await h.evaluate("(()=>{const el=document.querySelector('[data-vr-step=\"2\"]');if(el&&!el.open)el.querySelector(\"summary\").click();document.querySelector(\"[data-vr-native-text]\")?.scrollIntoView({block:\"center\"});})()");
for(const theme of ['light','dark','black']){await h.evaluate('document.documentElement.dataset.theme='+JSON.stringify(theme));await h.screenshot('settings-'+theme+'.png');}await h.screenshot('settings-narrow.png',760,980);
 await h.navigate(true);const f=fixtures[0];await h.evaluate('window.p18Api.setFixture('+JSON.stringify({name:f.name,base64:(await fs.readFile(f.path)).toString('base64')})+')');await h.waitFor('!!document.querySelector("[data-vr-text-environment]")');
 assert.equal((await h.evaluate('window.p18Api.structuredTextAvailability()')).ready,false);await h.evaluate('document.querySelector("[data-vr-native-text] button").click()');assert.ok(await h.evaluate('Array.from(document.querySelectorAll("button")).some(e=>e.disabled&&e.textContent.includes("换成真字体"))'));await h.screenshot('browser-disabled.png',760,760);
 assert.deepEqual(h.errors,[]);report.checks.push({name:'固定 OCR / 字体颜色 / 去字保护 / Worker / 真文字 / PDF 桥接 / 三主题 / 窄屏 / 浏览器灰显',passed:true});report.calls=h.calls;
}catch(e){report.errors.push(String(e.stack??e));console.error(e);process.exitCode=1;if(h)await h.screenshot('browser-failure.png').catch(()=>{});}
finally{if(h){report.browserErrors=h.errors;await h.close();}await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'structured-text-browser.json'),JSON.stringify(report,null,2));}
