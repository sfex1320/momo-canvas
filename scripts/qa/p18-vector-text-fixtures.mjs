/** 从本工作区既有总稿和已保存 OCR 提取启航夹具；无真实 OCR。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
export async function prepareQihangTextFixture(cache){
 const source=JSON.parse(await fs.readFile('work/build-cache/parts-fixtures/p13-multisample-rows/exhibition.json','utf8')),title=source.rows.find(r=>r.text==='启航新征程');if(!title)throw Error('缺少启航固定 OCR');
 const item=source.items.find(i=>i.id===title.itemId),width=source.input.fixtureSize.width,height=source.input.fixtureSize.height;
 const x=Math.floor(item.box[0]*width),y=Math.floor(item.box[1]*height),w=Math.min(width-x,Math.ceil(item.box[2]*width)),h=Math.min(height-y,Math.ceil(item.box[3]*height)),scale=Math.min(1,1024/w,1024/h),ow=Math.round(w*scale),oh=Math.round(h*scale);
 const req=createRequire(path.resolve('package.json')),entry=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));if(!entry)throw Error('缺少已有 canvas 依赖');
 const {createCanvas,loadImage}=req(path.resolve('node_modules/.pnpm',entry,'node_modules/@napi-rs/canvas')),image=await loadImage(await fs.readFile(source.path)),canvas=createCanvas(ow,oh);canvas.getContext('2d').drawImage(image,x,y,w,h,0,0,ow,oh);
 const file=path.resolve(cache,'qihang-source.png');await fs.mkdir(cache,{recursive:true});await fs.writeFile(file,canvas.toBuffer('image/png'));
 return {name:'qihang',path:file,original:source.path,crop:[x,y,w,h],workingSize:[ow,oh],rows:source.rows.filter(r=>r.itemId===title.itemId).map(r=>({text:r.text,confidence:r.confidence,polygon:r.polygon.map(([px,py])=>[(px-x)*ow/w,(py-y)*oh/h])}))};
}
