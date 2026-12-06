/** 现有 SVG 的背景合并：真实浏览器栅格化，不调用模型或 GPU。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/up-s5/core');
const temporary = resolve(process.env.TEMP ?? 'work/build-cache/ux-e/tmp');
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = temporary;
await fs.mkdir(out, { recursive: true }); await fs.mkdir(temporary, { recursive: true });
assert.ok(existsSync('src/core/vectorBackground.ts'), '已有 SVG 缺少背景对象分析、拟合和非破坏替换能力');
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const port = Number(process.env.MOMO_QA_PORT ?? 1581);
let server, browser;
try {
  server = await createServer({ root, configFile: false, configLoader: 'runner', cacheDir: join(out, 'vite'), logLevel: 'error', optimizeDeps: { entries: [], noDiscovery: true }, server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false } });
  await server.listen(); browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/scripts/qa/vector-background-core.html`, { timeout: 120000 });
  const result = await page.evaluate(async () => {
    const core = await import('/src/core/vectorBackground.ts');
    const fit = await import('/src/core/backgroundFit.ts');
    const {sanitizeSvg}=await import('/src/core/sanitizeSvg.ts');
    const {auditSvg}=await import('/src/core/vectorRebuild/svgAudit.ts');
    const width = 320, height = 240;
    const model = { kind: 'linear', space: 'linear-srgb', angle: 0, stops: [{position:0,color:'#B01828'},{position:1,color:'#EA4048'}] };
    const foreground = '<g id="foreground" transform="translate(4 2)"><text x="28" y="54" font-size="28" fill="#FFFFFF">POSTER</text><path d="M90 190L170 75L245 190Z" fill="#284ACB"/><circle cx="250" cy="65" r="18" fill="#F8D040"/></g>';
    const strips = Array.from({length:16}, (_, index) => { const color = fit.sampleBackground(model, (index+.5)/16, .5).map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join(''); return `<rect id="strip-${index}" x="${index*20}" y="0" width="20" height="240" fill="#${color}"/>`; }).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240"><defs><linearGradient id="momo-background"><stop stop-color="#FF0000"/></linearGradient></defs><g id="background">${strips}</g>${foreground}</svg>`;
    const original = svg;
    const info = await core.inspectVectorBackground(svg);
    const selectedKeys = info.objects.filter(o=>o.label.startsWith('strip-')).map(o=>o.key);
    const raster = async text => { const url=URL.createObjectURL(new Blob([text],{type:'image/svg+xml'}));try {const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas');c.width=width;c.height=height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,width,height).data;}finally{URL.revokeObjectURL(url);} };
    const truthSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240"><defs>${fit.backgroundModelToSvg(model,'truth')}</defs><rect width="320" height="240" fill="url(#truth)"/>${foreground}</svg>`;
    const source = { data: await raster(truthSvg), width, height };
    // 对应源位图保留全部前景，并含压缩纹和一块独立深色污点；拟合仍应排除离群色。
    for(let y=100;y<170;y++)for(let x=30;x<55;x++)for(let c=0;c<3;c++)source.data[(y*width+x)*4+c]=c?4:12;
    const fitted = await core.fitVectorBackground(svg, { selectedKeys, kind:'linear', source });
    const result = await core.replaceVectorBackground(svg, { selectedKeys, model:fitted.model });
    const solidSource = {data:fit.renderBackground({kind:'solid',space:'linear-srgb',stops:[{position:0,color:'#C72838'}]},width,height,{dither:false}),width,height};
    const solidFit = await core.fitVectorBackground(svg, {selectedKeys,kind:'solid',source:solidSource});
    const solid = await core.replaceVectorBackground(svg, {selectedKeys,model:solidFit.model});
    const weighted = await core.fitVectorBackground(svg, {selectedKeys,kind:'solid'});
    const truth = await raster(truthSvg), actual=await raster(result.svg), fg=await raster(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240">${foreground}</svg>`);
    let sum=0,n=0,foregroundChanges=0;
    for(let i=0;i<actual.length;i+=4){if(!fg[i+3]){for(let c=0;c<3;c++){sum+=Math.abs(actual[i+c]-truth[i+c]);n++;}}else if(fg[i+3]===255){for(let c=0;c<4;c++)if(actual[i+c]!==truth[i+c])foregroundChanges++;}}
    const doc=new DOMParser().parseFromString(solid.svg,'image/svg+xml');
    const after=await core.inspectVectorBackground(result.svg);
    const smooth={kind:'smooth',space:'linear-srgb',stops:[{position:0,color:'#A01020'},{position:1,color:'#E04040'}],coefficients:[[.3,.2,.03],[.01,.01,.005],[.02,.01,.005]]};
    const approximation=await core.replaceVectorBackground(svg,{selectedKeys,model:smooth});
    const occlusion=`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60" viewBox="0 0 80 60"><rect id="base" width="80" height="60" fill="#C72838"/><rect id="front" x="10" y="10" width="40" height="30" fill="#00AAFF"/><rect id="dirty-overlay" x="20" y="20" width="15" height="15" fill="#C82838"/></svg>`;
    const occ=await core.inspectVectorBackground(occlusion);
    const guarded=await core.replaceVectorBackground(occlusion,{selectedKeys:occ.objects.filter(o=>o.label!=='front').map(o=>o.key),model:{kind:'solid',space:'linear-srgb',stops:[{position:0,color:'#C72838'}]}});
    const ids=[...new DOMParser().parseFromString(result.svg,'image/svg+xml').querySelectorAll('[id]')].map(n=>n.id);
    const valid=svg.replace(foreground,'<g id="foreground" transform="translate(4 2)"><path d="M90 190L170 75L245 190Z" fill="#284ACB"/><circle cx="250" cy="65" r="18" fill="#F8D040"/></g><text font-family="sans-serif" font-size="28" fill="#FFFFFF"><tspan x="28" y="54">POSTER</tspan></text>');
    const strictResult=await core.replaceVectorBackground(valid,{selectedKeys,model:fitted.model});
    const audit=auditSvg(strictResult.svg),sanitizeStable=sanitizeSvg(result.svg)===result.svg;
    const weightedSvg='<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60" viewBox="10 20 80 60"><g transform="translate(10 20)"><rect id="wide" width="60" height="60" fill="#FF0000"/><rect id="small" x="60" width="20" height="60" fill="#0000FF"/></g></svg>';
    const wi=await core.inspectVectorBackground(weightedSvg),wf=await core.fitVectorBackground(weightedSvg,{selectedKeys:wi.objects.map(o=>o.key),kind:'solid'}),wr=await core.replaceVectorBackground(weightedSvg,{selectedKeys:wi.objects.map(o=>o.key),model:wf.model});
    const shiftedDoc=new DOMParser().parseFromString(wr.svg,'image/svg+xml'),shiftedBackground=shiftedDoc.getElementById(wr.backgroundObjectId);
    let referenceRejected=false,cancelled=false,unsafeRemoved=false;
    try {const referencing=weightedSvg.replace('</svg>','<use href="#wide"/></svg>');await core.replaceVectorBackground(referencing,{selectedKeys:['object-1'],model:wf.model});}catch(error){referenceRejected=/引用/.test(error.message);}
    const controller=new AbortController();controller.abort();try{await core.inspectVectorBackground(svg,{signal:controller.signal});}catch(error){cancelled=error.name==='AbortError';}
    const unsafe=await core.inspectVectorBackground(svg.replace('<svg ','<svg onload="alert(1)" ').replace('</svg>','<script>alert(1)</script><image href="https://example.com/a.png"/></svg>'));
    unsafeRemoved=!/onload|<script|https:\/\/example/.test(unsafe.svg);
    return { info: {objects:info.objects.length,suggestedKeys:info.suggestedKeys,selectedKeys}, fitted, summary:result.summary, merged:result.mergedObjects, comparison:result.comparison, backgroundMae:sum/n, foregroundChanges, solidColor:solid.model.stops[0].color, solidObjects:doc.querySelectorAll('[id^="momo-background-object"]').length, removedStrips:doc.querySelectorAll('[id^="strip-"]').length, weighted, unchanged:svg===original, foregroundPreserved:result.svg.includes(foreground), uniqueIds:ids.length===new Set(ids).size, afterObjects:after.objects.length, smoothWarning:approximation.warning, smoothKind:approximation.model.kind, guardWarning:guarded.warning, guardChanged:guarded.comparison.changedPixels, audit,sanitizeStable,areaWeightedColor:wf.model.stops[0].color,shiftedOrigin:[shiftedBackground.getAttribute('x'),shiftedBackground.getAttribute('y')],referenceRejected,cancelled,unsafeRemoved,svg:result.svg,solidSvg:solid.svg };
  });
  assert.equal(result.info.selectedKeys.length,16); assert.ok(result.info.suggestedKeys.length>=12);
  assert.equal(result.merged,16); assert.equal(result.solidObjects,1); assert.equal(result.removedStrips,0);
  assert.equal(result.solidColor,'#C72838'); assert.equal(result.foregroundChanges,0); assert.ok(result.backgroundMae<=1,JSON.stringify(result));
  assert.equal(result.comparison.changedPixels,0); assert.ok(result.unchanged); assert.ok(result.foregroundPreserved);
  assert.ok(result.uniqueIds); assert.ok(result.afterObjects>0); assert.match(result.summary,/背景：线性渐变.*合并 16 个对象/);
  assert.match(result.smoothWarning,/柔光曲面.*近似/); assert.ok(['linear','radial'].includes(result.smoothKind));
  assert.ok(result.guardChanged>0); assert.match(result.guardWarning,/前景.*撤销|前景.*恢复/);
  assert.equal(result.audit.ok,true,JSON.stringify(result.audit)); assert.ok(result.sanitizeStable); assert.equal(result.areaWeightedColor,'#BF0040');
  assert.deepEqual(result.shiftedOrigin,['10','20']); assert.ok(result.referenceRejected); assert.ok(result.cancelled); assert.ok(result.unsafeRemoved);
  await fs.writeFile(join(out,'metrics.json'),JSON.stringify(result,null,2));
  await fs.writeFile(join(out,'gradient-result.svg'),result.svg); await fs.writeFile(join(out,'solid-result.svg'),result.solidSvg);
  console.log(JSON.stringify({...result,svg:undefined,solidSvg:undefined},null,2));
  console.log('通过：矢量背景对象合并、稳健拟合、渐变、原尺寸前景比较、消毒、唯一ID与原稿恢复');
} finally { await browser?.close(); await server?.close(); }
