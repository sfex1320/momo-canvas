// 对Photoshop实际重绘的PNG验收，防止结构自读回通过但文字不可见。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime,'请设置 MOMO_QA_NODE_MODULES');
const sharp=require(join(runtime,'sharp')),dir='docs/qa/poster-rebuild/artifacts';
assert.match(await readFile(join(dir,'photoshop-roundtrip.tsv'),'utf8'),/result\tPASS/);
async function boxes(file){
 const {data,info}=await sharp(join(dir,file)).removeAlpha().raw().toBuffer({resolveWithObject:true});
 assert.equal(info.width,2048);assert.equal(info.height,2048);
 const found=[];
 for(const [y0,y1] of [[150,450],[450,800]]){
  let b=[2048,2048,0,0];
  for(let y=y0;y<y1;y++)for(let x=0;x<1800;x++){
   const p=(y*info.width+x)*info.channels;
   if(data[p]<100&&data[p+1]<100&&data[p+2]<100)b=[Math.min(b[0],x),Math.min(b[1],y),Math.max(b[2],x),Math.max(b[3],y)];
  }
  assert.ok(b[2]>b[0]&&b[3]>b[1],`${file}的文字区域不可见`);found.push(b);
 }
 return found;
}
const preview=await boxes('fixture-preview.png'),reports=[];
assert.match(await readFile(join(dir,'native/native-roundtrip.txt'),'utf8'),/result\tPASS/);
for(const [dpi,file] of [[72,'photoshop-72-regenerated.png'],[300,'photoshop-300-regenerated.png'],[300,'native/native-preview.png']]){
 const actual=await boxes(file);
 for(let i=0;i<preview.length;i++){
  const a=preview[i],b=actual[i],dx=Math.abs(a[0]+a[2]-b[0]-b[2])/2,dy=Math.abs(a[1]+a[3]-b[1]-b[3])/2;
  const area=v=>(v[2]-v[0]+1)*(v[3]-v[1]+1),intersection=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0])+1)*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1])+1),iou=intersection/(area(a)+area(b)-intersection);
  reports.push({dpi,file,text:i,preview:a,photoshop:b,dx,dy,iou});
  assert.ok(dx<=3&&dy<=3,`文字中心偏移 ${dx},${dy}`);assert.ok(iou>=.95,`字框IoU ${iou}`);
 }
}
const output=process.env.MOMO_QA_EVIDENCE??dir;await mkdir(output,{recursive:true});
await writeFile(join(output,'pixel-validation.json'),JSON.stringify(reports,null,2));
console.log('通过：Photoshop普通与原生包文字可见，72/300DPI中心偏移≤3px、字框IoU≥0.95（仅本夹具）');
