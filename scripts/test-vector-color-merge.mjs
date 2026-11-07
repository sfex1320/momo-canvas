import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {backend} from './vector-structured-test-utils.mjs';
import assert from 'node:assert/strict';
const root=process.cwd(),tmp=path.resolve(process.env.MOMO_QA_CACHE??process.env.TEMP??'work/build-cache/p12-vmerge','color-merge-unit');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=tmp;
await fs.mkdir(tmp,{recursive:true});
const require=createRequire(path.resolve('package.json')),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const files=['structured/svgObjects','structured/pipeline','structured/colorMerge','structured/corrections','structuredCandidate','structuredEditing'];
let api={};for(const name of files){const file=path.join(tmp,name.replaceAll('/','-')+'.mjs');const r=await build({entryPoints:['src/core/vectorRebuild/'+name+'.ts'],bundle:true,write:false,format:'esm',platform:'node'});await fs.writeFile(file,r.outputFiles[0].text);Object.assign(api,await import(pathToFileURL(file).href+'?'+Date.now()));}
const colors=['#ffffff','#fefefe','#111111'];
function sample(){const labels=Int16Array.from([0,0,0,0,0,0,1,2,0,0,0,0,0,0,0,-1]);return {labels,coverages:colors.map((_,c)=>Float32Array.from(labels,n=>n===c?1:0)),palette:colors.map((hex,i)=>({id:String(i),hex,rgb:[i,i,i],lab:[i*5,0,0],pixels:0,share:0})),diagnostics:{selected:3}};}
const pmerge={kind:'paletteMerge',source:'测试',from:[colors[1]],into:colors[2]};
test('无合并保持对象及逐字节不变；全局重映射、占比与覆盖率重算，不污染输入',()=>{const p=sample(),before=structuredClone(p);assert.equal(api.applyColorMerges(p,[],4,4),p);const r=api.applyColorMerges(p,[pmerge],4,4);assert.equal(r.palette.length,2);assert.equal(r.labels[6],r.labels[7]);assert.equal(r.palette[1].pixels,2);assert.equal(r.palette[1].share,2/16);assert.equal(r.coverages[1][6],1);assert.deepEqual(p,before);});
test('框选默认包含整块；相交按实际像素判定并纳入整块；默认目标取入选块面积最大色',()=>{const p=sample(),c={kind:'regionMerge',source:'测试',box:[2,1,4,2]};const r=api.applyColorMerges(p,[c],4,4);assert.equal(r.labels[6],r.labels[7]);assert.equal(r.palette.find(c=>c.hex===colors[0]).pixels,13);const narrow={...c,box:[2,1,3,2],into:colors[2]};assert.equal(api.applyColorMerges(p,[narrow],4,4).labels[6],api.applyColorMerges(p,[narrow],4,4).labels[7]);const whole=api.applyColorMerges(p,[{...c,box:[0,0,2,1],into:colors[2],partial:true}],4,4);assert.equal(whole.palette.find(c=>c.hex===colors[2]).pixels,14);assert.equal(api.applyColorMerges(p,[{...c,box:[0,0,2,1],into:colors[2]}],4,4).palette[0].pixels,13);});
test('按顺序合并与 JSON 往返；目标渐变保留，纯色目标丢弃来源渐变',()=>{const p=sample();p.palette[1].gradient={type:'linear',stops:['#000000','#ffffff']};const r=api.applyColorMerges(p,[{...pmerge,from:[colors[2]],into:colors[1]}],4,4);assert.deepEqual(r.palette[1].gradient,p.palette[1].gradient);assert.equal(api.applyColorMerges(p,[pmerge],4,4).palette[1].gradient,undefined);const list=[pmerge,{kind:'regionMerge',source:'测试',box:[2,1,4,2],partial:true,into:colors[0]}];assert.deepEqual(api.copyStructureCorrections(JSON.parse(JSON.stringify(list)),4,4),list);assert.equal(api.applyColorMerges(p,list,4,4).palette.length,1);});
test('校验拒绝非法 hex、空来源、越界、非布尔相交及不存在目标；结构解析忽略合并',()=>{for(const c of [{...pmerge,into:'red'},{...pmerge,from:[]},{kind:'regionMerge',source:'测试',box:[-1,0,2,2]},{kind:'regionMerge',source:'测试',box:[0,0,2,2],partial:1}])assert.throws(()=>api.validateStructureCorrections([c],4,4));assert.throws(()=>api.applyColorMerges(sample(),[{...pmerge,into:'#abcdef'}],4,4),/目标/);assert.throws(()=>api.copyStructureCorrections([{...pmerge,unknown:1}],4,4));assert.deepEqual(api.resolveStructureCorrections({},[pmerge],4,4),[]);});
test('Lab 单链聚类包含传递关系；色差为零只聚合同色',()=>{const p=sample().palette;assert.deepEqual(api.similarColorGroups(p,6).map(g=>g.length),[3]);assert.deepEqual(api.similarColorGroups(p,0).map(g=>g.length),[1,1,1]);});
test('真实多段渐变参与相近色分组；全局及区域合并均只继承目标填色',()=>{
 const p=sample(),gradient={type:'linear',x1:0,y1:0,x2:4,y2:0,stops:[{offset:0,color:'#ffccdd'},{offset:.5,color:'#ffeeaa'},{offset:1,color:'#ffffff'}]};p.palette[1].gradient=gradient;
 const saved=structuredClone(p);assert.equal(api.similarColorGroups(p.palette,6)[0].find(c=>c.gradient).gradient,gradient);
 for(const kind of ['paletteMerge','regionMerge'])for(const into of [colors[1],colors[2]]){
  const c=kind==='paletteMerge'?{kind,source:'测试',from:[colors[1],colors[2]],into}:{kind,source:'测试',box:[2,1,4,2],into};
  const r=api.applyColorMerges(p,[c],4,4),target=r.palette.find(c=>c.hex===into);
  assert.deepEqual(target.gradient,into===colors[1]?gradient:undefined);assert.equal(r.labels[6],r.labels[7]);
 }
 assert.deepEqual(p,saved,'合并不污染来源的渐变色标');
});
test('Alpha 覆盖率相加、透明标签保持；框选外像素不改色；同色相邻块自然连通',()=>{
  const p=sample();p.coverages[0][6]=.25;p.coverages[1][6]=.75;p.coverages[1][15]=.2;
  const r=api.applyColorMerges(p,[pmerge],4,4);assert.equal(r.labels[15],-1);assert.ok(Math.abs(r.coverages[1][15]-.2)<1e-6);assert.equal(r.coverages[0][6],.25);assert.equal(r.coverages[1][6],.75);
  const region=api.applyColorMerges(p,[{kind:'regionMerge',source:'测试',box:[2,1,4,2],into:colors[2]}],4,4);assert.equal(region.coverages[0][6],0);assert.equal(region.coverages[region.palette.findIndex(p=>p.hex===colors[2])][6],1);assert.equal(region.labels[0],0);
  assert.throws(()=>api.validateStructureCorrections([pmerge],4,4,[{hex:colors[0]}]),/目标/);
});
test('相交默认目标只统计框内面积，凹形块包围框相交但像素不相交时不入选',()=>{
  const p=sample();p.labels=Int16Array.from([0,0,0,0,0,1,1,0,0,1,1,0,0,0,0,0]);p.coverages=p.palette.map((_,c)=>Float32Array.from(p.labels,n=>n===c?1:0));
  const r=api.applyColorMerges(p,[{kind:'regionMerge',source:'测试',box:[0,1,3,3],partial:true}],4,4);assert.equal(r.palette.length,1);assert.equal(r.palette[0].hex,colors[1]);
  assert.equal(api.colorMergeRegions(p,[1,1,3,3],4,4,true).length,1);
});

test('框选手势不要求语义部件，反向拖框归一化并拒绝退化框',()=>{
 const g={kind:'regionMerge',start:[4,3],end:[1,1]};const c=api.makeCorrection({parts:[]},g,'','','left',4,4);assert.deepEqual(c,{kind:'regionMerge',source:'面板框选合并',box:[1,1,4,3]});assert.throws(()=>api.makeCorrection({parts:[]},{...g,end:[4,1]},'','','left',4,4),/区域|校对/);
});

test('框内目标色像素也清除旧混色覆盖率，保留总 Alpha',()=>{const p=sample();p.coverages[1][7]=.25;p.coverages[2][7]=.75;const r=api.applyColorMerges(p,[{kind:'regionMerge',source:'测试',box:[2,1,4,2],into:colors[2]}],4,4);assert.equal(r.palette.length,2);assert.equal(r.coverages[r.palette.findIndex(p=>p.hex===colors[2])][7],1);});

test('框选渐变拟合可回放、删除恢复；高残差保持纯色并提示',()=>{
 const w=64,h=48,rgba=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)rgba.set([240-x,190-x,150-x,255],(y*w+x)*4);
 const options={colorCount:8},c={kind:'regionMerge',source:'手动渐变',box:[0,0,w,h],mode:'gradient'},p=api.prepareColorPalette(rgba,w,h,options,[c]);
 assert.equal(p.palette.length,1);assert.ok(p.palette[0].gradient);assert.deepEqual(api.copyStructureCorrections(JSON.parse(JSON.stringify([c])),w,h),[c]);
 assert.deepEqual(api.prepareColorPalette(rgba,w,h,options,[c]),p);assert.equal(api.prepareColorPalette(rgba,w,h,options,[]).palette.length,8);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)rgba.set((x+y)%2?[240,20,20,255]:[20,30,240,255],(y*w+x)*4);
 const bad=api.prepareColorPalette(rgba,w,h,options,[c]);assert.ok(bad.diagnostics.mergeWarnings?.[0].includes('残差'));assert.equal(bad.palette[0].gradient,undefined);
});

test('固定颜色数下预览与管线色板一致；自动关闭时手动渐变仍输出',async()=>{
 const w=64,h=48,rgba=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)rgba.set([240-x,190-x,150-x,255],(y*w+x)*4);
 for(const gradient of ['auto','off']){const options={colorCount:8,gradient,layering:'stacked'},corrections=gradient==='off'?[{kind:'regionMerge',source:'手动补救',box:[0,0,w,h],mode:'gradient'}]:[];
 const preview=api.prepareColorPalette(rgba,w,h,options,corrections),r=await api.structuredRedraw({rgba,width:w,height:h,options,structureCorrections:corrections},backend);
 assert.deepEqual(preview.palette,r.plan.palette);assert.ok(r.svg.includes('<linearGradient'));assert.ok(preview.palette.some(c=>c.gradient));}
});
test('渐变和纯色代表 hex 相同时仍可按稳定 ID 指定目标，旧 hex 仍兼容',()=>{
 const p=sample();p.palette[1].hex=p.palette[0].hex;p.palette[1].gradient={type:'linear',x1:0,y1:0,x2:4,y2:0,stops:[{offset:0,color:'#ffffff'},{offset:1,color:'#dddddd'}]};
 const into=api.paletteColorKey(p.palette[1]),c={kind:'paletteMerge',source:'渐变目标',from:[colors[2]],into};assert.equal(into,'gradient:1');
 api.validateStructureCorrections([c],4,4,p.palette);const r=api.applyColorMerges(p,[c],4,4);assert.equal(r.labels[6],r.labels[7]);assert.ok(r.palette[r.labels[7]].gradient);assert.deepEqual(api.copyStructureCorrections([c],4,4),[c]);
});

test('叠放比较两个渐变场时不因平均色相同而删除反向渐变',async()=>{
 const gradient={type:'linear',x1:0,y1:0,x2:10,y2:0,stops:[{offset:0,color:'#ffffff'},{offset:1,color:'#444444'}]},opposite={...gradient,stops:gradient.stops.slice().reverse().map((s,i)=>({...s,offset:i}))};
 const paint=(d,fill,g)=>({d,fill,stroke:'none',width:0,...(g?{gradient:g}:{})});
 const result=api.stackPaints([paint('M0,0L10,0L10,10L0,10Z M2,2L8,2L8,8L2,8Z','#999999',gradient),paint('M2,2L8,2L8,8L2,8Z M3,3L7,3L7,7L3,7Z','#111111'),paint('M3,3L7,3L7,7L3,7Z','#999999',opposite)]);
 assert.equal(result.filter(p=>p.gradient).length,2);
 const px=await backend.renderToPixels(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">${api.paintGroups(result,'反向')}</svg>`,10,10);
 assert.ok(px.rgba[(5*10+3)*4]<px.rgba[(5*10+6)*4]-30,'实际 PNG 内区保留反向颜色变化');
});

test('渐变填孔后不能把上方深色文字当作底部边框的冗余岛删除（实际 PNG）',async()=>{
 const paint=(d,fill,gradient)=>({d,fill,stroke:'none',width:0,...(gradient?{gradient}:{})});
 const rect=(a,b,c,d)=>`M${a},${b}L${c},${b}L${c},${d}L${a},${d}Z`;
 const gradient={type:'linear',x1:4,y1:0,x2:92,y2:0,opaqueSource:true,stops:[{offset:0,color:'#f8d18a'},{offset:1,color:'#a8634e'}]};
 const letter=rect(30,25,66,71)+' '+rect(36,31,60,45)+' '+rect(36,51,60,65);
 const paints=[paint(rect(0,0,96,96)+' '+rect(4,4,92,92),'#272727'),paint(rect(4,4,92,92)+' '+rect(30,25,66,71),'#ddbb88',gradient),paint(letter,'#272727')];
 const r=api.stackPaints(paints),svg=`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96">${api.paintGroups(r,'嵌套背景')}</svg>`,px=await backend.renderToPixels(svg,96,96);
 const DARK_INK_RETENTION_MIN=.9;let dark=0,total=0;
 for(let y=25;y<71;y++)for(let x=30;x<66;x++)if(x<36||x>=60||y<31||y>=65||y>=45&&y<51){total++;if(Math.max(...px.rgba.slice((y*96+x)*4,(y*96+x)*4+3))<80)dark++;}
 assert.ok(dark/total>=DARK_INK_RETENTION_MIN,`文字深色保留率 ${dark/total}`);
});

test('关闭自动渐变且挖空模式时，手动渐变仍作为有效背景输出',async()=>{
 const w=64,h=48,rgba=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)rgba.set([240-x,190-x,150-x,255],(y*w+x)*4);
 const r=await api.structuredRedraw({rgba,width:w,height:h,options:{gradient:'off',layering:'cutout'},structureCorrections:[{kind:'regionMerge',source:'手动补救',box:[0,0,w,h],mode:'gradient'}]},backend);
 assert.ok(r.svg.includes('<linearGradient'),'手动生成的渐变背景不能被当作纸张丢弃');assert.ok(r.metrics.color.maeRGB<2);
});
