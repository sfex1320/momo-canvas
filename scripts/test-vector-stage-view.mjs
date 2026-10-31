/** 预览锚点数学、滚轮单位与移动能力门；仅运行纯函数。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const req=createRequire(import.meta.url),ts=req('typescript');
const source=await fs.readFile(new URL('../src/modules/canvas/vectorStageView.ts',import.meta.url),'utf8').catch(()=> '');
assert.ok(source.includes('zoomAtPoint'),'必须提供可独立测试的锚点换算');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {zoomAtPoint,wheelZoom,candidateSupportsMove}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const size={width:600,height:400},viewport={width:400,height:300},point={x:125,y:90};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
for(const [zoom,next] of [[1,2],[2,.8],[2,100],[1,.001]]){
  const before={zoom,scrollLeft:180,scrollTop:90};
  const after=zoomAtPoint(before,point,size,viewport,next);
  const offset=(extent,z,v)=>Math.max(8,(v-extent*z)/2);
  for(const [axis,extent,v] of [['x',size.width,viewport.width],['y',size.height,viewport.height]]){
    const scroll=axis==='x'?'scrollLeft':'scrollTop';
    const pixel=(before[scroll]+point[axis]-offset(extent,zoom,v))/zoom;
    const expected=Math.max(0,Math.min(Math.max(0,extent*after.zoom+16-v),pixel*after.zoom+offset(extent,after.zoom,v)-point[axis]));
    close(after[scroll],expected);
    if(after[scroll]>0&&after[scroll]<extent*after.zoom+16-v)close((after[scroll]+point[axis]-offset(extent,after.zoom,v))/after.zoom,pixel);
  }
  assert.ok(after.zoom>=.25&&after.zoom<=8);
}
assert.equal(zoomAtPoint({zoom:1,scrollLeft:0,scrollTop:0},point,size,viewport,100).zoom,8);
assert.equal(zoomAtPoint({zoom:1,scrollLeft:0,scrollTop:0},point,size,viewport,0).zoom,.25);
close(wheelZoom(1,-100,0,300),1.1);
close(wheelZoom(1,-3,1,300),1.1);
close(wheelZoom(1,-1,2,300),1.1);
close(wheelZoom(1,-50,0,300),Math.sqrt(1.1));
assert.equal(wheelZoom(8,-100,0,300),8);
assert.equal(wheelZoom(.25,100,0,300),.25);
for(const engine of ['inkvec-constrained','inkvec-quality','vtracer-baseline'])assert.equal(candidateSupportsMove({engine}),false);
console.log('PASS zoomAtPoint：双轴锚点、居中偏移、滚动边界及0.25–8钳制');
console.log('PASS wheelZoom：像素/行/页归一化、1.1乘法档位与上下限');
console.log('PASS candidateSupportsMove：三引擎均禁用');
const types=ts.transpileModule(await fs.readFile(new URL('../src/core/types.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const typesURL='data:text/javascript;base64,'+Buffer.from(types).toString('base64');
const {DEFAULT_HOTKEYS,HOTKEY_LABEL}=await import(typesURL);
const actions=['vectorStageSelect','vectorStageHand','vectorStageMove'];
assert.deepEqual(actions.map(a=>DEFAULT_HOTKEYS[a]),['shift+v','shift+h','m']);
for(const action of actions){assert.ok(HOTKEY_LABEL[action]);assert.equal(Object.values(DEFAULT_HOTKEYS).filter(key=>key===DEFAULT_HOTKEYS[action]).length,1);}
const hotkeysJS=ts.transpileModule(await fs.readFile(new URL('../src/core/hotkeys.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace('"./types"',JSON.stringify(typesURL));
const {normalizeHotkeys}=await import('data:text/javascript;base64,'+Buffer.from(hotkeysJS).toString('base64'));
assert.equal(normalizeHotkeys({vectorStageHand:''}).vectorStageHand,'');
assert.equal(normalizeHotkeys({vectorStageHand:'shift+q'}).vectorStageHand,'shift+q');
assert.equal(normalizeHotkeys({}).vectorStageSelect,'shift+v');
console.log('PASS 快捷键：三处登记、默认无冲突、加载迁移保留手改与解绑');
