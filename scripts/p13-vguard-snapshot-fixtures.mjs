/** 为真实快照回归生成当前源码的输入，不读取其他轮次的运行产物。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {loadApi,backend,cache,out} from './vector-continuous-gradient-utils.mjs';
const api=await loadApi();
for(const [name,file]of [['balloons-gold','1793900229269_iKXdwk.png'],['balloons','1793975819938_oRx6gO.png']]){
 const input=await backend.decode(await fs.readFile(path.join('work/build-cache/parts-fixtures/real-20261106/assets',file))),options={tolerance:1,gradient:'auto',layering:'stacked',structureOptimize:'off'};
 const before=await api.structuredRedraw({...input,options},backend),after=await api.optimizeStructure(before,[],{...input,options:{...options,structureOptimize:'auto'}},backend);
 await fs.writeFile(path.join(cache,name+'-before-result.json'),JSON.stringify(before));await fs.writeFile(path.join(cache,name+'-current-result.json'),JSON.stringify(after));
 await fs.writeFile(path.join(out,name+'-current-guard.json'),JSON.stringify({name,file,producer:'p13-vguard-snapshot-fixtures.mjs',before:{objects:before.parts.length},after:{objects:after.parts.length}},null,2));console.log('已生成真实快照夹具：'+name);
}
