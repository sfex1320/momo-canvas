/** 原图/旧叠放/新叠放/挖空的同位置4倍裁片与SVG文档顺序。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createCanvas,loadImage,cache,evidence,fixtures} from './p16-v-utils.mjs';
export async function strip(file,images,box){
  const [x,y,w,h]=box,zoom=4,gap=8,header=32,canvas=createCanvas(w*zoom*4+gap*3,h*zoom+header),ctx=canvas.getContext('2d');
  ctx.fillStyle='#dedede';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='16px "Microsoft YaHei"';ctx.fillStyle='#161616';ctx.imageSmoothingEnabled=false;
  for(let i=0;i<4;i++){const image=await loadImage(await fs.readFile(images[i])),left=i*(w*zoom+gap);ctx.fillText(['原图','修复前叠放','修复后叠放','挖空'][i],left+8,22);ctx.drawImage(image,x,y,w,h,left,header,w*zoom,h*zoom);}
  await fs.writeFile(file,canvas.toBuffer('image/png'));
}
if(process.argv[1]?.replaceAll('\\','/').endsWith('/p16-v-evidence.mjs')){
  const crops=[['palette','top',[1600,110,220,120]],['palette','star',[570,70,200,160]],['palette','tree',[80,1530,200,160]],['sofa','lamp',[1930,640,200,150]],['sofa','cup',[2140,1180,190,150]],['sofa','blanket',[2240,2010,200,160]]],rows=[];
  for(const [name,detail,box] of crops){const source=fixtures.find(([n])=>n===name)[1],cutout=await fs.access(path.join(cache,name+'-after-cutout.png')).then(()=>name+'-after-cutout.png',()=>name+'-before-cutout.png'),images=[source,path.join(cache,name+'-before-stacked.png'),path.join(cache,name+'-after-stacked.png'),path.join(cache,cutout)],file=detail==='top'?'palette-top.png':name+'-'+detail+'.png';
    try{await strip(path.join(evidence,file),images,box);rows.push({name,detail,box,zoom:4,file,cutout});}catch(error){rows.push({name,detail,error:String(error)});process.exitCode=1;}
  }
  const svg=await fs.readFile(path.join(cache,'palette-after-stacked.svg'),'utf8');await fs.writeFile(path.join(evidence,'palette-fixed.svg'),svg);
  const layers=[],stack=[{part:'',z:0}],attr=(tag,name)=>tag.match(new RegExp('\\b'+name+'="([^"]*)"'))?.[1];
  for(const [tag] of svg.matchAll(/<\/?(?:g|path)\b[^>]*>/g)){
    if(tag.startsWith('</g')){stack.pop();continue;}
    if(tag.startsWith('<g')){const current={...stack.at(-1)};if(attr(tag,'data-part')){current.part=attr(tag,'data-part');current.z=Number(attr(tag,'data-z'));}stack.push(current);continue;}
    layers.push({order:layers.length+1,...stack.at(-1),name:attr(tag,'data-element'),role:attr(tag,'data-role'),id:attr(tag,'id')});
  }
  await fs.writeFile(path.join(evidence,'crops.json'),JSON.stringify(rows,null,2));await fs.writeFile(path.join(evidence,'layers.json'),JSON.stringify(layers,null,2));
  await fs.writeFile(path.join(evidence,'layers-table.md'),'| 底→顶 | 对象名 / SVG id | data-role |\n|---:|---|---|\n'+layers.map(p=>`| ${p.order} | ${p.name}<br>\`${p.id}\` | ${p.role} |`).join('\n')+'\n');
  console.log(JSON.stringify({crops:rows,layers:layers.length}));
}
