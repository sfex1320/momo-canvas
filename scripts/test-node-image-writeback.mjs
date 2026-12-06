import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const require=createRequire(import.meta.url),ts=require('typescript');
const {build,transform}=createRequire(require.resolve('vite/package.json'))('esbuild');
const previewBundle=await build({stdin:{contents:'export * from "./src/core/nodeImages";export * from "./src/core/charPresets";',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
const previewModule={exports:{}};
new Function('module','exports',previewBundle.outputFiles[0].text)(previewModule,previewModule.exports);
const {nodeMainImage,CHAR_DELIVERABLES}=previewModule.exports;

// 执行生产文件里的私有写回函数；仅隔离画布宿主，不调用图片模型、原生壳或用户持久化。
const source=await readFile(resolve('src/core/nodeEdit.ts'),'utf8');
const tree=ts.createSourceFile('nodeEdit.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
const writer=tree.statements.find(statement=>ts.isFunctionDeclaration(statement)&&statement.name?.text==='writeMainImage');
assert.ok(writer,'生产主图写回函数存在');
const helpers=['mediaBoard','assertMediaCurrent','imageSlot'].map(name=>{
  const declaration=tree.statements.find(statement=>ts.isFunctionDeclaration(statement)&&statement.name?.text===name);
  assert.ok(declaration,`生产主图写回依赖 ${name} 存在`);return declaration.getText(tree);
});
const compiled=await transform('const mediaScopes=new Map();\n'+helpers.join('\n')+'\n'+writer.getText(tree),{loader:'ts',format:'cjs',target:'es2022'});

const make=(type,data)=>({id:'编辑目标',type,position:{x:0,y:0},data});
function host(node){
  const updates=[];
  const state={nodes:[node],edges:[],updateData(id,patch,options){
    assert.equal(id,node.id);updates.push({patch,options});node.data={...node.data,...patch};
  }};
  const write=new Function('useBoard','nodeMainImage','CHAR_DELIVERABLES',`${compiled.code}\nreturn writeMainImage;`)({getState:()=>state},nodeMainImage,CHAR_DELIVERABLES);
  return {write:()=>write(node.id,'编辑后.png'),updates};
}
function written(type,data,expected){
  const node=make(type,structuredClone(data)),before=structuredClone(node.data),{write,updates}=host(node);
  assert.ok(nodeMainImage(node),'编辑前有真实图片');write();
  assert.equal(nodeMainImage(node),'编辑后.png','写回后编辑入口与预览读取新图');
  assert.equal(updates.length,1);assert.deepEqual(updates[0].options,{commit:true,boardId:undefined},'无活动编辑范围时使用当前画布并保留撤销提交');
  assert.equal(node.data.status,'done');assert.equal(node.data.error,undefined);
  expected(node.data,before);
}

const cases=[];const test=(name,run)=>cases.push({name,run});
test('普通图片更新 src 并保留其它数据',()=>written('image',{src:'原图.png',name:'海报',status:'running',error:'旧错误'},data=>{assert.equal(data.src,'编辑后.png');assert.equal(data.name,'海报');assert.equal(data.results,undefined);}));
for(const type of ['imageGen','comfy','relight','multiAngle'])test(`${type} 替换真实选图且保留其它候选`,()=>written(type,{results:['首图.png','选中图.png','末图.png'],picked:1},data=>{assert.deepEqual(data.results,['首图.png','编辑后.png','末图.png']);assert.equal(data.picked,1);}));
for(const picked of [9,-1,.5,NaN,'1'])test(`陈旧 picked=${String(picked)} 写回预览回退的首张`,()=>written('comfy',{results:['实际显示.png','其它图.png'],picked},data=>{assert.deepEqual(data.results,['编辑后.png','其它图.png']);assert.equal(data.picked,0);}));
test('损坏首项写回首个有效结果且不压缩其它索引',()=>written('comfy',{results:[undefined,23,'实际显示.png','末图.png'],picked:0},data=>{assert.deepEqual(data.results,[undefined,23,'编辑后.png','末图.png']);assert.equal(data.picked,2);}));
test('重复图片仍写入实际选中的候选位置',()=>written('imageGen',{results:['同图.png','同图.png'],picked:1},data=>{assert.deepEqual(data.results,['同图.png','编辑后.png']);assert.equal(data.picked,1);}));
test('本地高清产物更新 result，避免创建不可见 results',()=>written('enhanceLocal',{result:'高清图.png',preset:'balanced',report:'原记录'},(data,before)=>{assert.equal(data.result,'编辑后.png');assert.equal(data.results,undefined);assert.equal(data.preset,before.preset);}));
test('长图有完整 result 时只更新完整图，不改变切片',()=>written('ecomImage',{result:'完整长图.png',slides:[{title:'一',img:'切片一.png'},{title:'二',img:'切片二.png'}],picked:1},(data,before)=>{assert.equal(data.result,'编辑后.png');assert.equal(data.results,undefined);assert.deepEqual(data.slides,before.slides);}));
test('长图无完整 result 时只更新实际显示的首个有效切片',()=>written('ecomImage',{slides:[{title:'待生成'},{title:'实际显示',img:'切片二.png',prompt:'原提示词'},{title:'其它',img:'切片三.png'}],picked:2},(data,before)=>{assert.equal(data.result,undefined);assert.equal(data.results,undefined);assert.deepEqual(data.slides,[before.slides[0],{...before.slides[1],img:'编辑后.png'},before.slides[2]]);}));
test('角色卡按当前勾选产物顺序更新对应键，保留其它产物',()=>written('charCard',{deliverables:['portrait','turnaround'],results:{portrait:['立绘.png'],turnaround:[undefined,'三视图.png','三视图二.png'],sheet:['未勾选.png']}},data=>{assert.deepEqual(data.results,{portrait:['立绘.png'],turnaround:[undefined,'编辑后.png','三视图二.png'],sheet:['未勾选.png']});assert.deepEqual(data.deliverables,['portrait','turnaround']);}));
for(const [type,data] of [
  ['sceneComposite',{result:'合成图.png'}],['vectorize',{svg:'<svg></svg>'}],['director',{cover:'封面.png'}],
  ['prompt',{result:'文字',results:['伪图片.png']}],['comfy',{results:[],videoResults:['视频.mp4']}],
  ['charCard',{outMode:'prompt',deliverables:['portrait'],results:{portrait:['旧图.png']}}],
])test(`${type} 非原位位图入口拒绝写回`,()=>{const node=make(type,data),before=structuredClone(node.data),{write,updates}=host(node);assert.throws(write,/图片|编辑|合成|矢量/);assert.equal(updates.length,0);assert.deepEqual(node.data,before);});

let failed=0;
for(const {name,run} of cases){try{run();console.log(`  ✓ ${name}`);}catch(error){failed++;console.error(`  ✗ ${name}: ${error.message}`);}}
console.log(`${cases.length-failed}/${cases.length} 主图写回回归通过；生产写回函数 + 实际主图读取，隔离画布宿主、零模型与用户数据写入。`);
if(failed)process.exitCode=1;
