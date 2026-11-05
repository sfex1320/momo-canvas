/** 汇集本轮原始截图供逐张视觉复核，不修改原始证据。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const root=resolve('docs/qa/p9d'),out=join(root,'contact-sheets');await mkdir(out,{recursive:true});const manifest=[];
for(const [kind,dir] of [['asset-zoom','asset-runtime'],['asset-group','asset-runtime'],['asset-group-preview','asset-runtime'],['strip-overflow','result-runtime'],['strip-grid','result-runtime']]){
 const c=createCanvas(1296,620),x=c.getContext('2d');x.fillStyle='#e8eaef';x.fillRect(0,0,c.width,c.height);
 let n=0;
 for(const width of [1280,1440])for(const theme of ['light','dark','black']){
  const name=`${kind}-${theme}-${width}.png`,path=join(root,dir,name),img=await loadImage(path);assert.equal(img.width,width);assert.equal(img.height,900);
  const col=n%3,row=Math.floor(n/3),w=432,h=270,scale=Math.min(w/img.width,h/img.height);x.drawImage(img,col*w,row*310+(h-img.height*scale)/2,img.width*scale,img.height*scale);
  x.fillStyle='#1c2333';x.font='14px Segoe UI';x.fillText(name,col*w+8,row*310+294);manifest.push({path:dir+'/'+name,width,height:900});n++;
 }
 await writeFile(join(out,kind+'.png'),c.toBuffer('image/png'));
}
assert.equal(manifest.length,30);await writeFile(join(root,'screenshots.json'),JSON.stringify(manifest,null,2));console.log('通过：30 张原始截图尺寸与清单，5 张联系表。');
