/** 原总稿与压缩/缩放变体；浏览器只解码本地字节，人工锚点独立于算法。 */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
export const expectedParts=[
 ['池塘草丛场景',[[65,370],[700,375],[350,60]]],
 ['萌宠运动会标题',[[920,80],[1295,207],[1070,360],[1333,115]]],
 ['路牌',[[130,445],[140,745],[68,522],[185,675]]],
 ['柯基',[[445,478],[574,625],[305,660]]],
 ['猫',[[790,470],[836,650],[681,610]]],
 ['奖牌',[[975,454],[1185,455],[1070,715]]],
 ['蓝色爪印',[[1300,450],[1335,526]]],['黄色爪印',[[1300,620],[1330,666]]],
 ['PLAY OUTSIDE标签',[[45,815],[80,792],[335,824]]],
 ['黑色爆炸线',[[430,780],[466,816]]],['黑色速度弧线',[[540,811],[650,780],[540,850]]],
 ['蓝色折线',[[714,829],[869,810]]],['绿色两道短线',[[923,828],[984,831]]],
 ['骨头',[[1073,805],[1138,842]]],['毛线球',[[1256,769],[1288,857],[1407,843]]],
 ['左草丛',[[65,1000],[150,920],[238,1034]]],['中草丛',[[335,1023],[399,980]]],['右草丛',[[495,1026],[539,946],[631,1037]]],
 ['领奖台2',[[700,960],[902,1050]]],['领奖台1',[[1009,926],[1084,1048]]],['领奖台3',[[1171,959],[1400,1050]]],
];
export function sheetMapping(result){
 const contains=(p,x,y)=>{const b=p.box;return x/1448>=b[0]&&y/1086>=b[1]&&x/1448<=(b[0]+b[2])&&y/1086<=(b[1]+b[3]);};
 return expectedParts.map(([name,anchors])=>({name,indices:result.parts.flatMap((p,i)=>anchors.every(([x,y])=>contains(p,x,y))?[i+1]:[])}));
}
export function verifyRealSheet(result){
 assert.equal(result.uniform,true,result.reason);assert.ok(result.parts.length>=19&&result.parts.length<=23,`总稿件数须为19–23，实际${result.parts.length}`);
 assert.ok(result.parts.every(p=>p.box[2]*p.box[3]<=.3),'任何单框不得超过整图30%');
 const mapping=sheetMapping(result);
 for(const {name,indices}of mapping)assert.equal(indices.length,1,`${name}须完整归到一个框，实际${JSON.stringify(indices)}`);
 const required=['池塘草丛场景','萌宠运动会标题','路牌','柯基','猫','PLAY OUTSIDE标签','黑色爆炸线','黑色速度弧线','左草丛','中草丛','右草丛','领奖台2','领奖台1','领奖台3'];
 assert.equal(new Set(mapping.filter(m=>required.includes(m.name)).map(m=>m.indices[0])).size,required.length,'必须独立的构件不得共用框');
 return mapping;
}
export async function realSheetFixtures(out){
 const runtime=process.env.MOMO_QA_NODE_MODULES;assert.ok(runtime,'请指定 MOMO_QA_NODE_MODULES');
 const {chromium}=require(join(runtime,'playwright'));await mkdir(out,{recursive:true});
 const source=await readFile('work/build-cache/parts-fixtures/real-sheet-fWN2EE.png');
 const bundle=await build({entryPoints:['src/core/partsDetect.ts'],bundle:true,platform:'browser',format:'iife',globalName:'partsDetector',write:false});
 const browser=await chromium.launch({headless:true});let results;
 try{
  const page=await browser.newPage();await page.route('**/*',r=>r.abort());await page.addScriptTag({content:bundle.outputFiles[0].text});
  results=await page.evaluate(async src=>{
   const img=new Image();img.src=src;await img.decode();const results=[];
   for(const [name,scale,quality]of [['original',1,null],['jpeg80',1,.8],['half',.5,null],['double',2,null]]){
    const c=document.createElement('canvas');c.width=img.naturalWidth*scale;c.height=img.naturalHeight*scale;const x=c.getContext('2d');x.drawImage(img,0,0,c.width,c.height);
    if(quality){const jpeg=new Image();jpeg.src=c.toDataURL('image/jpeg',quality);await jpeg.decode();x.drawImage(jpeg,0,0);}
    const detected=partsDetector.detectSheetParts(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);
    x.lineWidth=Math.max(1,2*scale);x.font=`bold ${Math.max(12,20*scale)}px sans-serif`;
    detected.parts.forEach((p,i)=>{const [a,b,w,h]=p.box.map((v,j)=>v*(j%2?c.height:c.width));x.strokeStyle='#df2445';x.strokeRect(a,b,w,h);x.fillStyle='#df2445';x.fillText(String(i+1),a+2,b+Math.max(12,20*scale));});
    results.push({name,width:c.width,height:c.height,...detected,overlay:c.toDataURL()});
   }
   return results;
  },`data:image/png;base64,${source.toString('base64')}`);
 }finally{await browser.close();}
 for(const r of results){await writeFile(join(out,r.name+'.png'),Buffer.from(r.overlay.split(',')[1],'base64'));delete r.overlay;r.mapping=sheetMapping(r);}
 await writeFile(join(out,'real-sheet.json'),JSON.stringify(results,null,2));return results;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const results=await realSheetFixtures(process.env.MOMO_QA_EVIDENCE??'docs/qa/parts-workflow-20261104/p6b/probe');
 for(const r of results)console.log(`${r.name}: ${r.parts.length}件 ${JSON.stringify(r.mapping)}`);
}
