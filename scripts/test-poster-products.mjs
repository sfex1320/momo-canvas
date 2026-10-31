import assert from 'node:assert/strict';
import {validatePosterPlan} from '../src/core/poster/skillContract.ts';
const plan=[
 {id:'ribbon',name:'彩带',role:'decoration',productId:'bottle',description:'ribbon',box:[0,0,1,1]},
 {id:'bottle',name:'香水',role:'subject',description:'bottle',box:[0,0,1,1]},
 {id:'bg',name:'背景',role:'background',description:'background',box:[0,0,1,1]},
];
assert.equal(validatePosterPlan({layers:plan},[]).ok,true);
assert.equal(validatePosterPlan({layers:plan.map(l=>l.id==='ribbon'?{...l,productId:'missing'}:l)},[]).ok,false,'悬空产品归属必须拦截');
const {productLinkNumbers,expandProductMoves,moveProductLayers}=await import('../src/core/poster/products.ts');
const layers=[...plan,{id:'other',name:'另一个产品',role:'subject'},{id:'glow',role:'decoration',productId:'bottle'},{id:'otherShadow',role:'decoration',productId:'other'}];
const links=productLinkNumbers(layers);
assert.equal(links.get('bottle'),links.get('ribbon'));
assert.equal(links.get('bottle'),links.get('glow'));
assert.notEqual(links.get('bottle'),links.get('other'));
assert.equal(links.get('bg'),undefined);
const nodes=layers.map((l,i)=>({id:l.id,type:'image',parentId:'poster',position:{x:i*10,y:20},data:{posterProductId:links.has(l.id)?(l.productId??l.id):undefined}}));
const change={id:'bottle',type:'position',position:{x:17,y:25},dragging:true};
const moved=expandProductMoves(nodes,[change]);
assert.deepEqual(moved.map(c=>c.id).sort(),['bottle','glow','ribbon']);
assert.deepEqual(moved.find(c=>c.id==='ribbon').position,{x:7,y:25});
assert.equal(expandProductMoves(nodes,[change,{...change,id:'ribbon',position:{x:7,y:25}}]).length,3,'多选联动不能重复加位移');
assert.equal(expandProductMoves([...nodes,{...nodes[0],id:'otherPoster',parentId:'another'}],[change]).length,3);
assert.equal(expandProductMoves(nodes,[{id:'bottle',type:'select',selected:true}]).length,1);
const positioned=plan.map(l=>({...l,box:[.1,.2,.3,.4]}));
const shifted=moveProductLayers(positioned,'bottle',.05,-.1);
assert.deepEqual(shifted.find(l=>l.id==='ribbon').box,[.15,.1,.3,.4]);
assert.deepEqual(shifted.find(l=>l.id==='bg').box,[.1,.2,.3,.4]);
console.log('通过：产品归属校验、产品及附属层联动、多选不重复移动、不同产品/画布隔离');
