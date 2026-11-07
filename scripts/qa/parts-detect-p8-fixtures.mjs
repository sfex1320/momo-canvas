/** 四张真实总稿及压缩/缩放变体；只解码本地字节，人工锚点不依赖检测结果。 */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {verifyRealSheet,sheetMapping} from './parts-detect-fixtures.mjs';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const definitions=[
 {id:'a-mengchong',file:'real-sheet-fWN2EE.png'},
 {id:'b-sunburst',file:'real-sheet-gongfu-sunburst.png'},
 {id:'c-flare',file:'real-sheet-gongfu-flare.png'},
 {id:'d-screenshot',file:'user-screenshot-mengchong.png',crop:{x:58,y:905,width:914,height:685}},
];
const sunburst=[
 ['三角牌与云朵牌',[[290,250],[450,900],[180,1200],[795,1230]]],
 ['主背景板',[[750,180],[2310,180],[750,1160],[2310,1160],[1730,850]]],
 ['竖幅',[[2430,250],[2895,1180]]],
 ['左气球柱',[[315,1390],[140,1610],[120,2000],[450,2020]]],
 ['右气球柱',[[2700,1260],[2840,1510],[2530,2020],[2880,2030]]],
 ['左云片',[[965,1380],[1110,1340],[1370,1420]]],
 ['右云片',[[1800,1420],[1940,1340],[2160,1410]]],
 ['2027云朵牌',[[800,1740],[1080,1485],[1400,1750]]],
 ['感恩同行云朵牌',[[1590,1740],[1770,1490],[2230,1740]]],
 ['蝴蝶',[[1430,1840],[1710,1850],[1570,2070]]],
];
const flare=[
 ['上半叠合体',[[280,300],[120,1450],[700,250],[2400,250],[2400,1450],[1150,1420]]],
 ['竖幅',[[2550,380],[2930,1490]]],
 ['下方左云',[[200,1960],[500,1600],[1000,1960]]],
 ['下方中云',[[1200,1960],[1530,1660],[1950,1960]]],
 ['下方右云',[[2130,1960],[2430,1710],[2870,1960]]],
];
const screenshot=[['标题',[[520,70],[830,195]]],['路牌',[[65,320],[80,459]]],['1号领奖台浅灰外框',[[594,572],[714,673]]]];
function mapping(result,expected,size){
 return expected.map(([name,anchors])=>({name,indices:result.parts.flatMap((p,i)=>anchors.every(([x,y])=>x/size[0]>=p.box[0]&&y/size[1]>=p.box[1]&&x/size[0]<=p.box[0]+p.box[2]&&y/size[1]<=p.box[1]+p.box[3])?[i+1]:[])}));
}
export function fixtureMapping(r){
 return r.fixture==='a-mengchong'?sheetMapping(r):mapping(r,r.fixture==='b-sunburst'?sunburst:r.fixture==='c-flare'?flare:screenshot,r.fixture==='d-screenshot'?[914,685]:[3008,2160]);
}
// 检查紧框而非外扩裁片；80%重叠会把面板内部碎块误当独立件。
export function fragmentPairs(parts){
 const pairs=[];
 parts.forEach((a,i)=>parts.forEach((b,j)=>{if(i===j)return;const x=a.fgBox,y=b.fgBox,intersection=Math.max(0,Math.min(x[0]+x[2],y[0]+y[2])-Math.max(x[0],y[0]))*Math.max(0,Math.min(x[1]+x[3],y[1]+y[3])-Math.max(x[1],y[1]));if(intersection/(x[2]*x[3])>=.8)pairs.push([i+1,j+1]);}));
 return pairs;
}
export function verifyFixture(r){
 assert.equal(r.uniform,true,r.reason);assert.deepEqual(fragmentPairs(r.parts),[],'不得存在前景紧框80%以上落入另一件的碎片');
 if(r.fixture==='a-mengchong')return verifyRealSheet(r);
 if(r.fixture==='b-sunburst'){
  assert.ok(r.parts.length>=9&&r.parts.length<=10,`Sunburst须9–10件，实际${r.parts.length}`);
  assert.ok(r.parts.every(p=>p.box[2]*p.box[3]<=.3),'Sunburst单框不得超过30%');
 }
 if(r.fixture==='d-screenshot'){assert.deepEqual(r.imageSize,[1209,1652]);assert.ok(r.parts.length>=18&&r.parts.length<=30,`截图须18–30件，实际${r.parts.length}`);}
 const groups=fixtureMapping(r);
 for(const {name,indices}of groups)assert.equal(indices.length,1,`${name}须完整归入一个框：${JSON.stringify(indices)}`);
 assert.equal(new Set(groups.map(g=>g.indices[0])).size,groups.length,'要求独立的构件不得合并');
 if(r.fixture==='c-flare')assert.equal(r.parts.length,5,'叠合体、竖幅、三朵云各一件，叠合体内不得残留碎片');
 if(r.fixture==='d-screenshot'){
  const title=r.parts[groups[0].indices[0]-1],sign=r.parts[groups[1].indices[0]-1];
  assert.ok(title.box[2]<.5&&title.box[3]<.45,'标题不得串入其他件');assert.ok(sign.box[2]<.23&&sign.box[3]<.4,'路牌不得串入小狗');
 }
 return groups;
}
export async function p8Fixtures(out,options={}){
 const runtime=process.env.MOMO_QA_NODE_MODULES;assert.ok(runtime,'请指定 MOMO_QA_NODE_MODULES');
 for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]??=resolve('work/build-cache/tmp');
 await mkdir(process.env.TEMP,{recursive:true});
 const {chromium}=require(join(runtime,'playwright'));await mkdir(out,{recursive:true});
 const inputs=await Promise.all(definitions.filter(d=>!options.fixture||d.id===options.fixture).map(async d=>({...d,src:`data:image/png;base64,${(await readFile(join('work/build-cache/parts-fixtures',d.file))).toString('base64')}`})));
 const bundle=await build({...options.source?{stdin:{contents:options.source,loader:'ts',resolveDir:process.cwd()}}:{entryPoints:['src/core/partsDetect.ts']},bundle:true,platform:'browser',format:'iife',globalName:'partsDetector',write:false});
 const browser=await chromium.launch({headless:true});let results;
 try{
  const page=await browser.newPage();await page.route('**/*',r=>r.abort());await page.addScriptTag({content:bundle.outputFiles[0].text});
  results=await page.evaluate(async ({inputs,originalOnly})=>{
   const results=[];
   for(const input of inputs){
    const img=new Image();img.src=input.src;await img.decode();
    const crop=input.crop??{x:0,y:0,width:img.naturalWidth,height:img.naturalHeight};
    for(const [name,scale,quality]of [['original',1,null],['jpeg80',1,.8],['half',.5,null],['double',2,null]]){
     if(originalOnly&&name!=='original')continue;
     const c=document.createElement('canvas');c.width=Math.round(crop.width*scale);c.height=Math.round(crop.height*scale);const ctx=c.getContext('2d');ctx.drawImage(img,crop.x,crop.y,crop.width,crop.height,0,0,c.width,c.height);
     if(quality){const jpeg=new Image();jpeg.src=c.toDataURL('image/jpeg',quality);await jpeg.decode();ctx.drawImage(jpeg,0,0);}
     const detected=partsDetector.detectSheetParts(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height);
     ctx.lineWidth=Math.max(1,2*scale);ctx.font=`bold ${Math.max(12,20*scale)}px sans-serif`;
     detected.parts.forEach((p,i)=>{for(const [box,color,dash]of [[p.fgBox,'#009969',[5,3]],[p.box,'#df2445',[]]]){const [x,y,w,h]=box.map((v,j)=>v*(j%2?c.height:c.width));ctx.strokeStyle=color;ctx.setLineDash(dash);ctx.strokeRect(x,y,w,h);}const x=p.box[0]*c.width,y=p.box[1]*c.height;ctx.fillStyle='#df2445';ctx.fillText(String(i+1),x+2,y+Math.max(12,20*scale));});
     results.push({fixture:input.id,name,width:c.width,height:c.height,imageSize:[img.naturalWidth,img.naturalHeight],crop,...detected,overlay:c.toDataURL()});
    }
   }
   return results;
  },{inputs,originalOnly:options.originalOnly});
 }finally{await browser.close();}
 for(const r of results){await writeFile(join(out,`${r.fixture}-${r.name}.png`),Buffer.from(r.overlay.split(',')[1],'base64'));delete r.overlay;r.mapping=fixtureMapping(r);r.fragments=fragmentPairs(r.parts);}
 await writeFile(join(out,'fixtures.json'),JSON.stringify(results,null,2));return results;
}
