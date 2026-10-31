import assert from 'node:assert/strict';
import {manualPosterPlan,clampPosterPlanBox,dragPosterPlanBox} from '../src/core/poster/manualPlan.ts';
import {validatePosterPlan} from '../src/core/poster/skillContract.ts';
const empty=manualPosterPlan({texts:[]});
assert.equal(empty.length,2);assert.equal(validatePosterPlan({layers:empty},[],'sam2').ok,true);
const copy=manualPosterPlan({texts:[{confirmedText:'山河同月'},{confirmedText:'月光所至，皆是故乡'}]});
assert.equal(copy.length,3);assert.equal(validatePosterPlan({layers:copy},['山河同月','月光所至，皆是故乡'],'sam2').ok,true);
const existing=[{id:'custom',name:'手工产品 A',role:'subject',description:'保留人工范围',box:[.1,.2,.3,.4]},{id:'bg',name:'背景',role:'background',description:'背景',box:[0,0,1,1]}];
const kept=manualPosterPlan({texts:[],plan:existing});assert.deepEqual(kept,existing);kept[0].box[0]=.6;assert.equal(existing[0].box[0],.1);
assert.deepEqual(dragPosterPlanBox([.1,.2,.3,.4],2,-2,'move'),[.7,0,.3,.4]);
const resized=dragPosterPlanBox([.2,.2,.3,.4],.1,-.1,'nw');assert.ok(Math.abs(resized[0]-.3)<1e-8);assert.ok(Math.abs(resized[2]-.2)<1e-8);assert.ok(Math.abs(resized[1]-.1)<1e-8);assert.ok(Math.abs(resized[3]-.5)<1e-8);
for(const handle of ['nw','ne','sw','se'])for(const delta of [[-10,-10],[10,10]]){const box=dragPosterPlanBox([.2,.2,.3,.4],...delta,handle,[1/2048,1/2048]);assert.ok(box[0]>=0&&box[1]>=0&&box[2]>0&&box[3]>0&&box[0]+box[2]<=1.00001&&box[1]+box[3]<=1.00001);}
assert.deepEqual(clampPosterPlanBox([.9,.9,.6,.6]),[.4,.4,.6,.6]);assert.throws(()=>clampPosterPlanBox([NaN,0,.3,.4]));
console.log('通过：无文字最简计划、文案归属、已有计划保留、原图拖动/四角缩放、像素最小尺寸与画布边界。');
