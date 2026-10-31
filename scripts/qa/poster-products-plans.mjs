// 测试使用人工明确的对象清单，隔离分离/补齐能力，不冒充自动识图规划。
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isolatedDescription} from '../../src/core/poster/isolation.ts';
import {validatePosterPlan} from '../../src/core/poster/skillContract.ts';
const root='.codex/poster-five-products-20260926',cases=JSON.parse(await readFile(join(root,'cases.json'),'utf8'));
const objects={
 '26':[
  ['ribbon','瓶颈粉色飘带','decoration','Only the pink ribbon tied at the perfume neck, including the bow and two tails. No bottle glass or cap.','补齐粉色丝带被瓶颈挡住的部分，保持原蝴蝶结和两条飘带的数量与位置，不画瓶子。'],
  ['product','琥珀香水瓶','subject','Only the amber perfume bottle and golden cap. Remove every piece of pink ribbon and its shadow, restore the bottle neck.','只补齐丝带遮挡的瓶颈与瓶身玻璃，金色盖和瓶形不变，不加瓶身文字、丝带、外部投影。'],
  ['shadow','香水投影','decoration','Only the soft gray cast shadow of the bottle on the tabletop, stretching towards the rear right. Transparent surroundings. No physical bottle or ribbon, no tabletop pixels. Preserve soft fractional alpha.','只输出原位置的灰色柔和产品投影，阴影之外真实透明，保留半透明渐变。不能画瓶子轮廓实体、台面或粉色丝带。']
 ],
 '27':[
  ['flower','瓶颈黄色花饰','decoration','Only the small pale yellow five-petal flower attached to the left of the bottle neck, with its short stem. No white bottle, no other flowers.','补齐固定在瓶颈的小黄花与短花梗，保留五片花瓣及原大小，不生成瓶子和其他花草。'],
  ['product','白色香薰瓶','subject','Only the white ceramic fragrance bottle. Remove the yellow flower and stem; reconstruct the surface underneath. No cast shadow.','补齐花饰遮挡的陶瓷瓶颈与左侧轮廓，保留瓶型和白瓷材质，不画花朵、花梗与外部阴影。'],
  ['shadow','香薰投影','decoration','Only the soft contact and cast shadow underneath and to the lower right of the bottle. No bottle, flower, or mint tabletop. Keep semitransparent gray pixels only.','只补齐产品在右下方台面上的柔和接触投影；以半透明灰色表现，其他区域透明，不画瓶子花饰和台面。']
 ],
 '28':[
  ['product','银色腕表','subject','Only the complete silver wristwatch, including dial and entire metal band as one product. No cyan halo, backdrop or external shadow.','补齐腕表可见缺口，表盘、表壳及整条金属表带作为同一产品保留。不生成青色光环、台面或外部投影。'],
  ['glow','腕表青色光晕','decoration','Only the soft cyan elliptical glow behind the watch. Complete the portion occluded by the watch. No watch, dial or band; no dark blue background. Preserve light falloff with real alpha.','只补齐被腕表遮住的青蓝色椭圆柔光，保持光环中心与原大小，边缘逐渐透明。绝不生成腕表、表盘、表带或深蓝背景。'],
  ['shadow','腕表底部投影','decoration','Only the dark contact shadow of the watch on the tabletop. No watch silhouette, no cyan halo and no tabletop. Transparent outside the soft shadow.','只输出腕表底部接触阴影，保留柔和半透明边缘，不画实体腕表、光晕或背景。']
 ],
 '29':[
  ['flower','礼盒粉色花饰','decoration','Only the single small pale pink rose attached to the upper right of the gift lid. No burgundy ribbon or box.','只补齐原来的一朵粉色玫瑰，保留花瓣结构、朝向和位置，不复制盒体或红色丝带。'],
  ['ribbon','礼盒酒红丝带','decoration','Only the complete burgundy ribbon wrapped around the box, including the bow. No rose and no cream box surfaces.','补齐盒体遮住的酒红色丝带段，保持一条连续丝带与一个蝴蝶结，不包含礼盒面和玫瑰。'],
  ['product','奶油白礼盒','subject','Only the closed cream rectangular gift box and lid. Remove ribbon and rose and reconstruct the smooth surfaces underneath. No cast shadow.','补齐被彩带和花饰挡住的奶油白盒面，保持盒盖接缝和透视，不生成彩带、玫瑰和投影。'],
  ['shadow','礼盒投影','decoration','Only the soft gray cast shadow of the box to the lower right. No box, ribbon, rose or violet tabletop. Preserve fractional transparency.','只输出礼盒向右下方的灰色投影，边缘柔和透明，不画盒子轮廓实体、彩带、花或紫色台面。']
 ],
 '30':[
  ['product','蓝色精华瓶','subject','Only the upright dark blue serum bottle with silver dropper cap. No mirrored bottle image, halo, background or external shadow.','补齐直立精华瓶本体与银色滴管盖，保持原瓶型和深蓝玻璃，不生成下方倒影、光晕和背景。'],
  ['reflection','精华瓶台面倒影','decoration','Only the vertically mirrored reflection below the serum bottle on the glossy tabletop, with gradual fading transparency. No upright bottle or opaque tabletop.','只补齐瓶子下方的镜面倒影，保持垂直反射方向和由近到远逐渐透明的衰减。不能生成直立实体瓶、金色光环或台面。'],
  ['glow','精华瓶金色光晕','decoration','Only the pale golden circular glow behind the bottle, including its occluded center. No upright bottle, reflection, or gray background. Soft alpha falloff.','只补齐原位置的淡金色圆形柔光晕，被瓶子挡住的部分自然连续，边缘逐渐透明。不能生成瓶子、倒影和深灰背景。']
 ]
};
const backgrounds={'26':'奶油色台面与暖灰背景','27':'浅薄荷绿色台面与同色背景','28':'哑光深蓝台面与深蓝背景','29':'淡紫色台面与淡紫背景','30':'微反光深灰台面与深灰背景'};
for(const c of cases){
 const plan=[{id:'text',name:'海报文字',role:'text',text:c.copy.join('\n'),description:`Only all original poster typography: ${c.copy.join('; ')}. Preserve exact original pixels and positions. No product, accessories, shadows, halos or reflections.`},
 ...objects[c.id].map(([id,name,role,description,completion])=>({id,name,role,description,completion,...(role==='decoration'?{productId:'product'}:{})})),
 {id:'background',name:'干净背景',role:'background',description:'Only the original complete background and tabletop, with uniform environmental illumination. Remove every product, accessory, all typography, product shadows, halos and reflections.',completion:`补齐完整${backgrounds[c.id]}，延续原有色调和台面透视。去掉全部文字、产品、装饰和它们的投影、光晕、倒影，只保留干净场景。不增加任何物体。`}].map(l=>({...l,box:[0,0,1,1]}));
 const valid=validatePosterPlan({layers:plan},c.copy);if(!valid.ok)throw Error(valid.errors.join('；'));
 const wf=JSON.parse(await readFile('integrations/ming/poster-1024.json','utf8'));wf['8'].inputs.value=plan.length;
 wf['10'].inputs.value=plan.map((l,i)=>`Layer ${i+1}: ${isolatedDescription(l,plan)}`).join('\n');wf['16'].inputs.seed=c.seed+500;
 wf['22'].inputs.filename_prefix=`MOMO_Poster_Five_Products_20260926/${c.id}/layers`;wf['21'].inputs.filename_prefix=`MOMO_Poster_Five_Products_20260926/${c.id}/composite`;
 await writeFile(join(root,c.id,'plan.json'),JSON.stringify(plan,null,2));await writeFile(join(root,c.id,'split-request.json'),JSON.stringify(wf,null,2));
}console.log('已保存 26–30 的人工对象清单、产品归属及生产 MING 请求；未提交模型');
