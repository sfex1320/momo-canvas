import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {isolatedDescription} from '../../src/core/poster/isolation.ts';
const plans={
 '02':[
  ['text','文字','text','All original poster typography only, including small text.'],
  ['bottle','香水瓶','subject','Only the complete glass perfume bottle and its cap at their original position. Preserve the bottle details and material; no flowers, petals or leaves.'],
  ['left-flower','左侧白花','decoration','Only the single white flower at the lower left behind the bottle, with its own petals and stamens. Exclude bottle and the right-side floral branch.'],
  ['right-flower','右侧花枝','decoration','Only the white floral branch behind the right side of the bottle. Exclude the perfume bottle and lower-left flower.'],
  ['background','背景','background','Champagne gold background and tabletop only, with all foreground objects removed.']
 ],
 '11':[
  ['text','文字','text','All original white poster typography only.'],
  ['bottle','精华瓶','subject','Only the complete blue glass serum bottle and dropper. No glass sphere, water surface or typography.'],
  ['sphere','透明球','decoration','Only the separate transparent glass sphere behind and right of the bottle. No bottle or water surface.'],
  ['background','背景','background','Dark teal background and rippling water surface only, without bottle or sphere.']
 ]
};
for(const [id,items]of Object.entries(plans)){
 const plan=items.map(([id,name,role,description])=>({id,name,role,description,box:[0,0,1,1]}));
 const dir=join('.codex/poster-repair-20260926',`isolation-${id}`);await mkdir(dir,{recursive:true});
 const wf=JSON.parse(await readFile('integrations/ming/poster-1024.json','utf8'));
 const old=JSON.parse(await readFile(`.codex/poster-tripartite-20260926/${id}/ming-api.json`,'utf8'));
 wf['4'].inputs.image=old['4'].inputs.image;wf['8'].inputs.value=plan.length;
 wf['10'].inputs.value=plan.map((l,i)=>`Layer ${i+1}: ${isolatedDescription(l,plan)}`).join('\n');
 wf['16'].inputs.seed=202609260000+Number(id);wf['22'].inputs.filename_prefix=`MOMO_Poster_Isolation_20260926/${id}/layers`;wf['21'].inputs.filename_prefix=`MOMO_Poster_Isolation_20260926/${id}/composite`;
 await writeFile(join(dir,'plan.json'),JSON.stringify(plan,null,2));await writeFile(join(dir,'request.json'),JSON.stringify(wf,null,2));
}console.log('已由产品逐层归属函数生成两份独立测试工作流');
