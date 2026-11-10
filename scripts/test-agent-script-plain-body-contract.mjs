import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const b=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export {agentTextContract} from './src/core/agentRuntime/content';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);
const tests=[
  ['真实修订','修改剧本','不要标题、起因发展结果等标签、说明或其他附加文字，只输出剧本正文','text'],
  ['真实目标','写剧本','根据故事梗概写一段约150字的短剧本正文，包含场景、动作和一句对白，只输出剧本正文','text'],
  ['目标指定正文','只交付剧本正文','根据梗概写作','text'],
  ['否定标题','写剧本','不需要任何标题','text'],
  ['否定标签','写剧本','不要起因、发展、结果等标签','text'],
  ['去掉标签','写剧本','去掉标题/标签','text'],
  ['无标题','写剧本','无标题','text'],
  ['普通三幕','写剧本','写一段三幕剧本，包含起因、发展、结果','script'],
  ['说明优先','创作说明','只输出剧本正文，不要标题','text'],
  ['报告优先','生成质检报告','输出检查报告，不要标题','text'],
  ['风格Bible优先','Style Bible','只输出剧本正文，不要标题','style'],
  ['道具Bible优先','Prop Bible','不要标题','prop'],
];
let pass=0;for(const [name,goal,instruction,kind] of tests){try{assert.deepEqual(m.exports.agentTextContract(goal,instruction),{kind,instruction});console.log('PASS '+name);pass++;}catch(e){console.error('FAIL '+name+': '+e.message);}}
console.log(`${pass}/${tests.length} 通过`);if(pass!==tests.length)process.exitCode=1;
