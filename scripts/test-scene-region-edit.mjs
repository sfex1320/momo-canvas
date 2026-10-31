import assert from 'node:assert/strict';
import {updateSceneSurface} from '../src/core/sceneComposite/continuity.ts';
const q=[[.1,.1],[.9,.1],[.8,.9],[.2,.9]];
const r={id:'wall',name:'墙',semantic:'墙',quad:q,polygon:q,holes:[],visibilityMask:'old-mask'};
const edited=updateSceneSurface([r],[],{...r,polygon:[[.2,.2],[.8,.2],[.7,.8],[.3,.8]]});
assert.equal(edited.regions[0].visibilityMask,undefined,'手改轮廓必须作废旧像素蒙版，否则预览继续使用旧边界');
const shifted=updateSceneSurface([r],[],{...r,quad:q.map(([x,y])=>[x,y+.01])});
assert.equal(shifted.regions[0].visibilityMask,undefined,'四角引起轮廓变化也必须作废旧蒙版');
console.log('区域手动编辑与蒙版一致性通过');

const {insertContourPoint,removeContourPoint}=await import('../src/core/sceneComposite/contourEdit.ts');
const square=[[0,0],[1,0],[1,1],[0,1]];
assert.deepEqual(insertContourPoint(square,[.5,.02]),[[0,0],[.5,0],[1,0],[1,1],[0,1]],'加点投影到最近边，不追加到末尾造成交叉');
assert.equal(removeContourPoint(square,1).length,3);
assert.equal(removeContourPoint([[0,0],[1,0],[0,1]],0).length,3,'至少三个顶点');

const {sceneDisconnectPlan}=await import('../src/core/sceneComposite/disconnect.ts');
const nodes=[{id:'g',type:'group'},{id:'a',parentId:'g',type:'image'},{id:'b',parentId:'g',type:'image'}];
assert.deepEqual(sceneDisconnectPlan(nodes,[{id:'e',source:'g',target:'s'}],'s','a'),{remove:['e'],reconnect:['b']});
assert.deepEqual(sceneDisconnectPlan(nodes,[{id:'e',source:'a',target:'s'}],'s','a'),{remove:['e'],reconnect:[]});
console.log('删除来源与组成员连线联动通过');

const fresh={...r,quad:q.map(([x,y])=>[x,y+.01]),polygon:q.map(([x,y])=>[x,y+.02]),visibilityMask:'new-pixel-mask'};
assert.equal(updateSceneSurface([r],[],fresh).regions[0].visibilityMask,'new-pixel-mask','重新识别返回的新像素蒙版不能被当成旧蒙版清掉');
