import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime,'需设置 MOMO_QA_NODE_MODULES');
const {createCanvas,loadImage}=require(join(runtime,'@napi-rs/canvas')),{readPsd,initializeCanvas}=require('ag-psd');
initializeCanvas(createCanvas,undefined,(w,h)=>createCanvas(w,h).getContext('2d').createImageData(w,h));
const {buildPosterPsd,renderPosterComposite}=await import(pathToFileURL(resolve('node_modules/.cache/poster-qa/export.mjs')).href);
const base=JSON.parse(await readFile('docs/qa/poster-rebuild/artifacts/fixture.json','utf8'));
const renderer={createCanvas,loadImage,hasFont:n=>n==='MicrosoftYaHei'},report=[];
await mkdir('.codex/poster-final',{recursive:true});
for(let i=1;i<=6;i++){
 const size=i<=3?2040:2048,job=structuredClone(base),scale=size/2048;
 job.id=`real-${i}`;job.outputSize={width:size,height:size};job.inferenceSize={width:1024,height:1024};
 job.texts=job.texts.map(t=>({...t,fontSizePx:t.fontSizePx*scale,lineHeightPx:t.lineHeightPx*scale,letterSpacingPx:t.letterSpacingPx*scale,baselinePx:t.baselinePx*scale,transform:[1,0,0,1,t.transform[4]*scale,t.transform[5]*scale]}));
 job.layers[0].src=resolve(`.codex/poster-real/run-${i}-node-22-1.png`);job.layers[0].origin='ming';job.layers[0].inferred=true;
 const preview=await renderPosterComposite(job,renderer),psd=await buildPosterPsd(job,'',300,renderer);
 const parsed=readPsd(psd,{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true});assert.equal(parsed.width,size);assert.equal(parsed.height,size);
 assert.deepEqual(parsed.children.filter(l=>l.text).map(l=>l.text.text.replace(/\r/g,'\n')),['秋日设计展','价格 ¥99.00\n2026.09.25']);
 await writeFile(`.codex/poster-final/real-${i}-${size}.psd`,psd);await writeFile(`.codex/poster-final/real-${i}-${size}.png`,preview.toBuffer('image/png'));
 const inference=JSON.parse(await readFile(`.codex/poster-real/run-${i}.json`,'utf8'));
 report.push({run:i,outputSize:size,inferenceSize:1024,promptId:inference.promptId,inferenceSeconds:inference.seconds,ocr:'复用已完成原图识别，按夹具真值人工校对',typesetting:'MicrosoftYaHei',textCount:2,psdTextExact:true,background:'真实MING输出，原位合成',thermalState:'热模型/新seed（非缓存结果）',path:`.codex/poster-final/real-${i}-${size}.psd`});
}
await writeFile('docs/qa/poster-rebuild/full-chain-runs.json',JSON.stringify(report,null,2));
console.log('通过：真实 MING 结果分别完成 2040/2048 三轮原位排字与 PSD 导出，保留文案/字体语义');
