/** 从本 worktree 的 HEAD 与任务开始时保存的差异恢复改前核心；只写 G 盘任务缓存。 */
import {readFile,writeFile,mkdir,copyFile,access} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join,resolve,relative} from 'node:path';
const dir=resolve('docs/qa/parts-workflow-20261104/p10c1'),base=resolve(process.env.TEMP??'work/build-cache/p10c1','baseline');
if(!base.startsWith(process.cwd()+'\\')&&!base.startsWith(process.cwd()+'/'))throw Error('基线缓存必须在当前worktree内');
await mkdir(join(base,'src/core'),{recursive:true});
for(const file of ['quickElements.ts','partsAssembly.ts','quickElementRules.ts','partsText.ts','partsTextColor.ts','maskCanvas.ts'])await writeFile(join(base,'src/core',file),execFileSync('git',['show','HEAD:src/core/'+file]).toString('utf8').replaceAll('\r\n','\n'));
const patch=join(base,'initial-core.diff');await writeFile(patch,(await readFile(join(dir,'initial-core.diff'),'utf8')).replaceAll('\r\n','\n'));
execFileSync('git',['apply','--directory='+relative(process.cwd(),base).replaceAll('\\','/'),patch]);
let mask=await readFile('src/core/partsMask.ts','utf8');mask=mask.replace('ElementAlphaCheck,QuickElementItem','QuickElementItem');const start=mask.indexOf('export const FULL_BLEED_COLOR_DELTA'),end=mask.indexOf('type Pixels =',start);
if(start<0||end<0)throw Error('无法恢复原P10b蒙版模块');
mask=mask.slice(0,start)+"import {inspectElementPixels,FULL_BLEED_COLOR_DELTA,FULL_BLEED_EDGE_FRACTION} from './quickElementRules';\nexport {FULL_BLEED_COLOR_DELTA,FULL_BLEED_EDGE_FRACTION} from './quickElementRules';\n\n"+mask.slice(end);await writeFile(join(base,'src/core/partsMask.ts'),mask);
for(const phase of ['before','after']){const dst=join(dir,`initial-core-perf-${phase}.json`);try{await access(dst);}catch{await copyFile(join(dir,`core-perf-${phase}.json`),dst);}}
console.log('已恢复改前核心到 '+base);
