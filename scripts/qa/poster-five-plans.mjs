// 明确的人工层归属计划用于隔离分离能力；不冒充自动识图规划。
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isolatedDescription} from '../../src/core/poster/isolation.ts';
const root='.codex/poster-five-local-20260926',cases=JSON.parse(await readFile(join(root,'cases.json'),'utf8'));
const objects={
 '21':[
  ['bottle','乳液瓶','subject','Only the pale green lotion bottle with its transparent cap at the lower center-left. Keep its original shape and package printing. No green leaf and no poster headline.','只补齐乳液瓶被遮挡的边缘，瓶后叶子完全去除，保持瓶子原外形与半透明瓶盖。'],
  ['leaf','独立叶片','decoration','Only the single large green leaf behind the bottle, extending to the upper right. Include the whole leaf blade and its veins. No part of the bottle.','把瓶子遮住的叶片左下部分补成一片完整叶子，叶脉自然连贯，不生成第二片叶子。']
 ],
 '22':[
  ['bottle','香水瓶','subject','Only the amber glass perfume bottle and gold cap at the lower center. Preserve clear glass contours. No orchid branch or flowers.','补齐瓶子本身，去除花枝及花瓣残留，保留原玻璃厚度和琥珀色液体。'],
  ['orchid','白兰花枝','decoration','Only the connected white orchid branch behind the bottle, diagonally from lower left to upper right. Include its petals, buds and stem. No bottle and no diffuse background haze.','补齐被瓶子遮挡的花梗，使它与原有花枝连贯；保留现有花朵数量与姿态，物体外干净透明，不扩大成背景块。']
 ],
 '23':[
  ['vessel','蓝色香炉','subject','Only the dark blue ceramic incense vessel at the lower center. The yellow rectangular talisman is a separate object; remove it from the vessel interior. No yellow paper or red symbols.','去掉香炉口中的符咒纸，补出完整椭圆炉口、内壁和后侧边缘，不改变香炉形状和蓝釉材质。'],
  ['talisman','金色符咒','decoration','Only the single upright yellow rectangular talisman paper with red ornamental symbols. Include the hidden bottom part behind the vessel. No vessel or blue background.','补齐被香炉遮挡的符咒底部，使之成为完整长方形纸张，延续已有纸质和红色符号，不增加第二张符咒。']
 ],
 '24':[
  ['ribbon','金色丝带','decoration','Only the complete connected gold ribbon and bow associated with the gift box. No red box surfaces and no poster text.','补齐被盒子遮住的丝带部分，保持蝴蝶结和连贯的带状结构，不把红色盒体复制进来。'],
  ['box','红色礼盒','subject','Only the red closed gift box at its original position. Remove all gold ribbon and bow pieces from the box faces and reconstruct the plain red surfaces.','补齐金色丝带遮住的红色盒面与盒盖边，保持盒子原透视，不出现丝带残留或凹痕。']
 ],
 '25':[
  ['slice','前景橙片','decoration','Only the single round cut orange slice in front of the bottle at the lower left. No bottle, no whole orange.','只保留并补齐前方的一片橙子切片，外轮廓完整，果肉纹理与原图一致。'],
  ['bottle','果汁瓶','subject','Only the orange juice bottle. Remove the foreground orange slice and the whole orange behind it. Complete the occluded lower-left bottle contour.','补齐被前方橙片挡住的瓶身左下方与瓶底，保留瓶型、透明玻璃和橙色液体，不能混入任何橙子果皮。'],
  ['orange','后景整橙','decoration','Only the one whole orange behind the bottle at lower right. Complete its hidden left contour. No juice bottle or orange slice.','补齐被瓶子遮住的整颗橙子左侧，形成完整圆润水果，不改变表皮质感，不复制前方橙子切片。']
 ]
};
for(const c of cases){
 const plan=[{id:'text',name:'海报文字',role:'text',description:`All poster text lines together, including: ${c.copy.join('; ')}. Include the full headline, subtitle, price and any additional small poster lettering visible in the source. Preserve exact text positions, transparent elsewhere. Do not include product package printing.`},...objects[c.id].map(([id,name,role,description,completion])=>({id,name,role,description,completion})),{id:'background',name:'干净背景',role:'background',description:'Only the complete original background and tabletop with natural lighting. Remove all objects, ornamental symbols, lettering and their residual outlines.'}].map(l=>({...l,box:[0,0,1,1]}));
 const wf=JSON.parse(await readFile('integrations/ming/poster-1024.json','utf8'));wf['8'].inputs.value=plan.length;
 wf['10'].inputs.value=plan.map((l,i)=>`Layer ${i+1}: ${isolatedDescription(l,plan)}`).join('\n');wf['16'].inputs.seed=c.seed+500;
 wf['22'].inputs.filename_prefix=`MOMO_Poster_Five_Local_20260926/${c.id}/layers`;wf['21'].inputs.filename_prefix=`MOMO_Poster_Five_Local_20260926/${c.id}/composite`;
 await writeFile(join(root,c.id,'plan.json'),JSON.stringify(plan,null,2));await writeFile(join(root,c.id,'split-request.json'),JSON.stringify(wf,null,2));
}console.log('已保存 5 份独立计划，层归属描述调用生产代码；未提交任务');
