import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const b=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export {agentTextContract} from './src/core/agentRuntime/content';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);
const tests=[
  ['真实复现','将剧本关键一幕转化为插画提示词','根据上游剧本，选择最关键的救援一幕，写一段可直接用于单张插画生成的视觉提示词，明确人物动作、灯塔、迷航小船、清晨海雾、空间关系与光线；符合剧本情节。画面不得出现任何文字、字母、数字、标识、水印或可辨认的信件字迹。只输出提示词。','text'],
  ['生图提示词','写一段可直接用于生图的视觉提示词','','text'],
  ['只输出','只输出提示词','','text'],
  ['英文提示词','write an image prompt for the key scene','','text'],
  ['改写','将剧本改写为图片提示词','','text'],
  ['整理','将剧本整理成视频提示词','','text'],
  ['编写','根据剧本编写镜头提示词','','text'],
  ['给出','给出绘画提示词','','text'],
  ['生成','生成图像提示词','','text'],
  ['仅返回','仅返回画面提示词','','text'],
  ['三幕剧本','写一段三幕剧本，包含起因、发展、结果','','script'],
  ['分镜附提示词','写分镜表并给每镜标注提示词','','storyboard'],
  ['分镜并生成提示词','写分镜表并给每镜生成提示词','','storyboard'],
  ['剧本并生成提示词','写一份剧本，并为关键一幕生成提示词','','script'],
  ['指令中结构化交付','分镜','写分镜表并给每镜生成提示词','storyboard'],
  ['剧本仅作来源','根据上游剧本写一段视觉提示词','','text'],
  ['剧本排除说明','写一段剧本，正文中不要出现提示词说明','','script'],
  ['否定提示词','写剧本，不要输出提示词','','script'],
  ['说明优先','创作说明','只输出提示词','text'],
  ['报告优先','输出质检报告','只输出提示词','text'],
  ['风格Bible优先','Style Bible','只输出提示词','style'],
  ['道具Bible优先','Prop Bible','写视觉提示词','prop'],
];
let pass=0;for(const [name,goal,instruction,kind] of tests){try{assert.deepEqual(m.exports.agentTextContract(goal,instruction),{kind,instruction});console.log('PASS '+name);pass++;}catch(e){console.error('FAIL '+name+': '+e.message);}}
console.log(`${pass}/${tests.length} 通过`);if(pass!==tests.length)process.exitCode=1;
