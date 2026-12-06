/** 多选组合表与依赖顺序；不使用真实模型或原生文件系统。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled=await build({entryPoints:['src/core/multiSelectActions.ts'],bundle:true,write:false,platform:'node',format:'cjs'});
const module={exports:{}};new Function('module','exports','require',bundled.outputFiles[0].text)(module,module.exports,require);
const {getMultiSelectActions,selectedRunOrder}=module.exports;
const node=(id,type,data={},x=0,y=0)=>({id,type,data,position:{x,y}});
const image=id=>node(id,'image',{src:`image:${id}`});
const runnable=['imageGen','llmText','enhanceLocal','videoGen'];
const ids=value=>value.actions.map(a=>a.id);
let checks=0;
function test(name,fn){fn();checks++;console.log('PASS '+name);}
test('任意组合保留通用动作，没有可运行节点不出现运行',()=>{
 const result=getMultiSelectActions([node('p','prompt',{text:'提示词'}),node('n','note',{text:'备注'})],runnable);
 for(const id of ['smartArrange','align','ignore','duplicate','group','save','delete'])assert.ok(ids(result).includes(id),id);
 for(const id of ['run','assets','batchEdit','reverse','tailSequence','ungroup'])assert.ok(!ids(result).includes(id),id);
});
test('全图片组合按同源预览解析结果并出现图片专用操作',()=>{
 const result=getMultiSelectActions([image('a'),node('b','imageGen',{results:['first','picked'],picked:1}),node('c','enhanceLocal',{result:'enhanced'})],runnable);
 assert.deepEqual(result.imageIds,['a','b','c']);assert.equal(result.canTailSequence,true);
 for(const id of ['save','assets','batchEdit','tailSequence','run'])assert.ok(ids(result).includes(id),id);
 assert.equal(result.actions.find(a=>a.id==='batchEdit').count,3);
});
test('图片加恰好一个提示词或文本节点出现反推，多目标不出现',()=>{
 for(const type of ['prompt','llmText']){
  const result=getMultiSelectActions([image('a'),node('text',type)],runnable);
  assert.equal(result.reverseAvailable,true);assert.equal(result.textTargetId,'text');
  assert.equal(result.canTailSequence,false);assert.equal(result.actions.find(a=>a.id==='assets').count,1);
 }
 assert.equal(getMultiSelectActions([image('a'),node('p','prompt'),node('t','llmText')],runnable).reverseAvailable,false);
 assert.equal(getMultiSelectActions([image('a'),node('n','note')],runnable).reverseAvailable,false);
});
test('视频与普通文本结果不误当图片，空图不出现图片操作',()=>{
 const result=getMultiSelectActions([node('v','video',{src:'movie'}),node('t','llmText',{result:'不是图片'}),node('e','image',{src:''})],runnable);
 assert.deepEqual(result.imageIds,[]);assert.deepEqual(result.mediaIds,['v']);assert.equal(result.reverseAvailable,false);
 for(const id of ['assets','batchEdit','reverse','tailSequence'])assert.ok(!ids(result).includes(id),id);
 assert.equal(result.actions.find(a=>a.id==='save').count,2);
});
test('已忽略与组能力，分镜切片不允许重新打包',()=>{
 assert.equal(getMultiSelectActions([node('a','prompt',{ignored:true}),node('b','note',{ignored:true})],runnable).allIgnored,true);
 assert.equal(getMultiSelectActions([node('g','group'),image('i')],runnable).canUngroup,true);
 assert.equal(getMultiSelectActions([{...image('i'),data:{src:'x',storyTile:true}},image('b')],runnable).canGroup,false);
});
test('依赖顺序经过未选中桥梁，上游在先，每个所选只出现一次',()=>{
 const nodes=[node('down','imageGen'),node('bridge','combine'),node('up','imageGen'),node('other','imageGen')];
 const edges=[{source:'up',target:'bridge'},{source:'bridge',target:'down'}];
 assert.deepEqual(selectedRunOrder(nodes,edges,['down','up','other','up'],runnable),['up','down','other']);
});
test('选中组展开成员，忽略成员不运行，隐式组输出也保持依赖',()=>{
 const nodes=[node('down','imageGen'),node('g','group'),{...node('member','imageGen'),parentId:'g'},{...node('ignored','imageGen',{ignored:true}),parentId:'g'}];
 const edges=[{source:'g',target:'down'}];
 assert.deepEqual(selectedRunOrder(nodes,edges,['down','g'],runnable),['member','down']);
});
console.log(`多选操作 ${checks} 项通过`);
