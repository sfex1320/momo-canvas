/** 只整理实际产物：逐path对照/来源快照/浏览器并排截图，不改测量值。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const dir='docs/qa/structured-simplify-20261103',cache='work/build-cache/structured-simplify';
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=path.resolve('work/build-cache/tmp');
const hash=s=>createHash('sha256').update(s).digest('hex');
function paths(svg){const counts=new Map();return [...svg.matchAll(/<path\b([^>]*)>/g)].map(m=>{
 const attrs=Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]])),d=attrs.d??'',name=attrs['data-element']??attrs.id??'',kind=name.replace(/^对象_[^_]+_/,'').replace(/_连通元素_\d+$/,''),index=(counts.get(kind)??0)+1;counts.set(kind,index);
 return {key:kind+'#'+index,kind,name:attrs.id,anchors:(d.match(/[MLC]/g)||[]).length,curves:(d.match(/C/g)||[]).length,sha256:hash(d)};
});}
const files={v2:'docs/qa/svg-structure-20261103/duck-192-cpu-after.svg',v3:'docs/qa/structured-speed-20261103/duck-192-cpu-after.svg',v3b:`${dir}/duck-192-default.svg`,minimum:`${dir}/duck-192-0.svg`},sets={};
for(const [key,file] of Object.entries(files))sets[key]=paths(await fs.readFile(file,'utf8'));
const keys=[...new Set([...sets.v3.map(p=>p.key),...sets.v3b.map(p=>p.key)])],rows=keys.map(key=>{
 const versions=Object.fromEntries(Object.entries(sets).map(([v,list])=>[v,list.find(p=>p.key===key)??null])),{v3,v3b}=versions,kind=v3b?.kind??v3.kind;
 const reason=!v3b?'移除重复内部白填色；可见白色由已有底形显露，独立黑色眼部及其高光孔仍保留':v3?.sha256===v3b.sha256?'几何未变':kind.startsWith('白色底形')?'折线改为共用三次拟合/共享切线；默认短手柄保护Alpha，简端结点与手柄均简化':kind==='填色_白色'?'外缘改曲线并补偿重复Alpha，内部白色不再重复拟合':kind==='填色_黄色'&&key.endsWith('#1')?'隐藏承托曲线拟合并后移到重复白外缘之后，避免透底':kind.startsWith('线条')?'保留有界DP；贴纸墨迹默认偏置校准，滑杆联动平滑/单侧预算/角点':'色面预算与底形覆盖匹配，简端同步平滑/单侧预算/角点';
 return {key,...versions,reason};
});
const totals=Object.fromEntries(Object.entries(sets).map(([k,list])=>[k,list.reduce((n,p)=>n+p.anchors,0)]));
assert.equal(totals.v2,1515);assert.equal(totals.v3,2499);assert.ok(totals.v3b<=1515);
await fs.writeFile(`${dir}/path-anchor-comparison.json`,JSON.stringify({countMethod:'逐SVG path计M/L/C终点（含显式重复闭合终点，和复核SVG口径一致）；另在曲线JSON中报告uniqueAnchors。',files,totals,rows},null,2));
const csvCell=s=>'"'+String(s??'').replaceAll('"','""')+'"';
await fs.writeFile(`${dir}/path-anchor-comparison.csv`,'\ufeff'+[['对象','V2默认','V3默认','V3b默认','V3b最简','V3b曲线段','原因'],...rows.map(r=>[r.key,r.v2?.anchors??0,r.v3?.anchors??0,r.v3b?.anchors??0,r.minimum?.anchors??0,r.v3b?.curves??0,r.reason]),['总计',totals.v2,totals.v3,totals.v3b,totals.minimum]].map(r=>r.map(csvCell).join(',')).join('\n'));
await fs.writeFile(`${dir}/fingerprint-changes.json`,JSON.stringify(rows.filter(r=>r.v3?.sha256!==r.v3b?.sha256),null,2));
await fs.mkdir(`${dir}/reproduction`,{recursive:true});
for(const [from,to] of [['work/build-cache/structured-simplify/before-src/interiorPaint.ts','interiorPaint-v3.ts'],['work/build-cache/structured-simplify/duck-192-before.json','duck-192-v3-measured.json'],['work/build-cache/structured-simplify/duck-192-before-1.svg','duck-192-v3-default.svg']])await fs.copyFile(from,`${dir}/reproduction/${to}`);
const oldFile='docs/qa/structured-speed-20261103/slider-2880.json',old=await fs.readFile(oldFile,'utf8'),oldRows=JSON.parse(old);
await fs.writeFile(`${dir}/reproduction/old-slider-metrics.json`,JSON.stringify({source:oldFile,sha256:hash(old),uniqueInitialTotalMs:[...new Set(oldRows.map(r=>r.metrics?.totalMs))],uniqueMetricsObjects:new Set(oldRows.map(r=>JSON.stringify(r.metrics))).size,rows:oldRows.map(({slider,anchors,elapsedMs,metrics})=>({slider,anchors,elapsedMs,metrics}))},null,2));
console.log('PASS：逐path真实SVG计数与逐条指纹原因',totals);
if(process.argv.includes('--tables-only'))process.exit(0);
const names=['duck-192','duck-2880','board-1','board-2','board-3'],summary=JSON.parse(await fs.readFile(`${dir}/slider-summary-${names.join('-')}.json`,'utf8'));
assert.deepEqual(summary.failures,[]);assert.equal(summary.summary.length,5);
const columns=[['source','原图'],['0','最简 0'],['default','默认'],['100','最细 100']];
const html=`<!doctype html><meta charset="utf-8"><title>V3b 实际SVG渲染对照</title><style>body{margin:0;background:#ddd;font-family:"Microsoft YaHei",sans-serif}section{padding:16px;width:1480px}h2{margin:0 0 10px;font-size:20px}.row{display:flex;gap:12px;margin:12px 0}.cell{width:356px}.image{height:340px;display:flex;align-items:center;justify-content:center}img{max-width:100%;max-height:100%}.white{background:#fff}.black{background:#171717}.label{font-size:15px;padding:6px 0}.sub{font-size:12px}</style>`+summary.summary.map(s=>`<section data-sample="${s.name}"><h2>${s.name} · 原图与实际SVG · 白/黑衬底</h2>`+[false,true].map(black=>`<div class="row">`+columns.map(([key,label])=>{const src=key==='source'?(s.name.startsWith('duck')?`work/build-cache/vector-samples/${s.name}.png`:`转矢量测试/画板 ${s.name.at(-1)}.png`):`${dir}/${s.name}-${key}.svg`,r=key==='source'?null:key==='default'?s.default:key==='0'?s.minimum:s.maximum;return `<div class="cell"><div class="image ${black?'black':'white'}"><img src="/${src}"></div><div class="label">${label}${r?` · ${r.anchors} 锚点`:''}</div><div class="sub">${r?`白衬MAE ${r.maeWhite.toFixed(5)} · 核心 ${r.coreMissing}/${r.coreExtra}`:''}</div></div>`;}).join('')+'</div>').join('')+'</section>').join('');
await fs.writeFile(`${cache}/comparisons.html`,html);
const {chromium}=createRequire(import.meta.url)('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),browser=await chromium.launch({headless:true,env:process.env,args:['--disk-cache-dir='+path.resolve(cache,'comparison-cache')]});
try{const page=await browser.newPage({viewport:{width:1536,height:1000}});await page.goto('http://[::1]:1430/'+cache+'/comparisons.html', { timeout: 120000 });await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));for(const name of names)await page.locator(`[data-sample="${name}"]`).screenshot({path:`${dir}/${name}-browser-comparison.png`});}finally{await browser.close();}
console.log('PASS：五图原图/最简/默认/最细真实浏览器SVG并排截图');
