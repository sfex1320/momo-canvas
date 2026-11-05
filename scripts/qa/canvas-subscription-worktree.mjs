/** 历史测试的固定源码根仅在本次子进程重定向到 worktree；不改测试断言。 */
import {registerHooks,createRequire,syncBuiltinESMExports} from 'node:module';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
const root=process.cwd().replaceAll('\\','/'),prefix=pathToFileURL(root+'/').href;
const baseline=process.env.MOMO_QA_BASELINE==='1',before=new Map();
const component=/^src\/(?:ui\/AtTextArea|modules\/(?:agent\/(?:AgentGroupInputControls|AgentInputControls|AgentRunFeed|AgentSeedControls|AgentSharedOutputControls|AgentStaticTextControls|CanvasPlanCards)|assets\/AssetLibrary|shell\/Titlebar|studio\/scripts\/SegmentWriter|canvas\/(?:CanvasInputReview|CanvasPalette|DesignTools|PosterRebuildPanel|ProductionPanel|nodes\/(?:DirectorNode|GroupNode|MultiAngleNode|PromptNode|RelightNode|SceneCompositeNode))))\.tsx$/;
function original(file){const rel=resolve(String(file)).replaceAll('\\','/').slice(root.length+1);if(!baseline||!component.test(rel))return;if(!before.has(rel))before.set(rel,execFileSync('git',['show','HEAD:'+rel],{cwd:root,encoding:'utf8'}));return before.get(rel);}
if(baseline){const require=createRequire(import.meta.url),fs=require('node:fs/promises'),sync=require('node:fs'),read=fs.readFile,readSync=sync.readFileSync;fs.readFile=async(file,options)=>{const source=original(file);return source===undefined?read(file,options):typeof options==='string'||options?.encoding?source:Buffer.from(source);};sync.readFileSync=(file,options)=>{const source=original(file);return source===undefined?readSync(file,options):typeof options==='string'||options?.encoding?source:Buffer.from(source);};syncBuiltinESMExports();}
registerHooks({load(url,context,nextLoad){const result=nextLoad(url,context);
 if(/\/esbuild\/lib\/main\.js$/.test(url)&&result.source){const source=Buffer.from(result.source).toString();return {...result,source:source+`\nconst p10dBuild=module.exports.build;module.exports={...module.exports,build:options=>p10dBuild({...options,loader:{'.md':'text',...options.loader},plugins:[...(globalThis.__p10dBaselinePlugin?[globalThis.__p10dBaselinePlugin]:[]),...(options.plugins||[])]})};`};}
 if(url.startsWith(prefix)&&/\.(?:mjs|cjs)(?:\?|$)/.test(url)&&result.source){const source=typeof result.source==='string'?result.source:Buffer.from(result.source).toString();return {...result,source:source.replaceAll('G:/Project/momo智能画布',root).replaceAll('node_modules/.cache/','work/build-cache/p10d2-temp/test-cache/')};}
 return result;
}});
if(baseline)globalThis.__p10dBaselinePlugin={name:'本任务修改前组件',setup(b){b.onLoad({filter:/\.tsx$/},a=>{const contents=original(a.path);if(contents!==undefined)return {contents,loader:'tsx',resolveDir:resolve(a.path,'..')};});}};
