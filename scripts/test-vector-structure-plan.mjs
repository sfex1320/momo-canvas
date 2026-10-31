/** 结构计划真实解析边界；不运行模型、图像或应用。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const req=createRequire(import.meta.url),ts=req('typescript');
const filename=path.join(root,'src/core/vectorRebuild/structurePlan.ts');
let sourceText;
try{sourceText=await fs.readFile(filename,'utf8');}catch(error){
  if(error.code!=='ENOENT')throw error;
  console.error('missing-feature: src/core/vectorRebuild/structurePlan.ts 尚不存在；没有运行时 RED 结论');
  process.exit(1);
}
const compiled=ts.transpileModule(sourceText,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext},fileName:filename});
const {parseVectorStructurePlan:parse,VECTOR_STRUCTURE_PLAN_SCHEMA:schema,VECTOR_STRUCTURE_PLAN_SYSTEM:system}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputText).toString('base64'));
const source=()=>({hash:'a'.repeat(64),width:320,height:240});
const part=(name='上侧轮廓',bbox=[.1,.2,.8,.7])=>({name,bbox,preserve:['外轮廓方向','原有缺口']});
const plan=()=>({subject:'疑似鸟形图案，身份待核',parts:[part()],uncertain:['遮挡后结构无法确认']});
const rows=[];
function test(name,fn){try{fn();rows.push({name,passed:true});console.log('PASS',name);}catch(error){rows.push({name,passed:false,error:String(error)});console.error('FAIL',name,String(error));}}
const reject=(value,s=source())=>assert.throws(()=>parse(value,s),Error);

test('程序绑定来源和确定性独立ID，模型不具有审批权',()=>{
  const input=plan(),s=source(),a=parse(input,s),b=parse(JSON.stringify(input),s);
  assert.deepEqual(a,b);assert.deepEqual(a.source,{hash:'a'.repeat(64),width:320,height:240});
  assert.equal(a.schemaVersion,1);assert.equal(a.coverage,'partial');assert.equal(a.identityVerified,false);assert.equal(a.geometryApproved,false);
  assert.equal(typeof a.parts[0].id,'string');assert.ok(a.parts[0].id.length>0);
  assert.deepEqual(a.parts[0].bbox,[.1,.2,.8,.7]);assert.deepEqual(a.parts[0].preserve,['外轮廓方向','原有缺口']);
});
test('原图和参考来源分别绑定且不共享输入引用',()=>{
  const input=plan(),s=source(),a=parse(input,s),b=parse(input,{hash:'b'.repeat(64),width:640,height:480});
  assert.notDeepEqual(a.source,b.source);assert.notEqual(a.parts[0].id,b.parts[0].id);
  input.parts[0].bbox[0]=0;input.parts[0].preserve[0]='改写';input.uncertain[0]='改写';s.hash='c'.repeat(64);
  assert.equal(a.source.hash,'a'.repeat(64));assert.equal(a.parts[0].bbox[0],.1);assert.equal(a.parts[0].preserve[0],'外轮廓方向');assert.deepEqual(a.uncertain,['遮挡后结构无法确认']);
});
test('来源必须有效SHA256和正安全整数尺寸',()=>{
  for(const hash of ['','bad','A'.repeat(64),'a'.repeat(63),true])reject(plan(),{...source(),hash});
  for(const key of ['width','height'])for(const value of [0,-1,.5,NaN,Infinity,true,'320',Number.MAX_SAFE_INTEGER+1])reject(plan(),{...source(),[key]:value});
  reject(plan(),null);reject(plan(),false);
});
test('模型额外来源、稳定ID、审批和unknown字段一律拒绝',()=>{
  for(const key of ['source','sourceHash','id','schemaVersion','coverage','identityVerified','geometryApproved','unknown','__proto__']){
    reject(JSON.parse(JSON.stringify(plan()).replace(/^\{/,`{${JSON.stringify(key)}:true,`)));
  }
  for(const key of ['id','sourceHash','confidence','mask']){const p=plan();p.parts[0][key]=true;reject(p);}
});
test('必填字段、对象类型和布尔冒充值不得静默接受',()=>{
  for(const key of ['subject','parts','uncertain']){const p=plan();delete p[key];reject(p);}
  for(const key of ['name','bbox','preserve']){const p=plan();delete p.parts[0][key];reject(p);}
  for(const value of [null,true,[],42])reject(value);
  for(const key of ['subject','parts','uncertain']){const p=plan();p[key]=true;reject(p);}
  for(const value of [null,true,[]]){const p=plan();p.parts=[value];reject(p);}
});
test('bbox必须四个有限number，禁止布尔值、越界和退化且不clamp',()=>{
  for(const bbox of [[0,0,1],[0,0,1,1,1],[0,0,0,1],[0,.8,1,.2],[.8,0,.2,1],[-.001,0,1,1],[0,0,1.001,1],[0,0,Infinity,1],[0,0,NaN,1],[false,0,1,1],['0',0,1,1],Array(4)]){const p=plan();p.parts[0].bbox=bbox;reject(p);}
  const p=plan();p.parts[0].bbox=[0,0,1,1];assert.deepEqual(parse(p,source()).parts[0].bbox,[0,0,1,1]);
});
test('uncertain必须存在但可空，空部件和空preserve不强造细节',()=>{
  const p={subject:'无法可靠识别的图形',parts:[],uncertain:[]};const a=parse(p,source());assert.deepEqual(a.parts,[]);assert.deepEqual(a.uncertain,[]);assert.equal(a.coverage,'partial');
  p.parts=[{name:'可见轮廓',bbox:[0,0,1,1],preserve:[]}];assert.deepEqual(parse(p,source()).parts[0].preserve,[]);
  for(const value of [null,'',true,[true],['  ']])reject({...plan(),uncertain:value});
});
test('同名不同位置是独立部件，完全重复记录拒绝而不合并',()=>{
  const p=plan();p.parts=[part('鸟',[0,0,.4,1]),part('鸟',[.6,0,1,1])];const a=parse(p,source());
  assert.equal(a.parts.length,2);assert.notEqual(a.parts[0].id,a.parts[1].id);assert.deepEqual(a.parts.map(x=>x.name),['鸟','鸟']);
  p.parts=[part(),part()];reject(p);p.parts[1].name='  上侧轮廓  ';reject(p);
});
test('文本trim后保留含义，禁止空白、类型错误及超长而非截断',()=>{
  const p=plan();p.subject='  图形  ';p.parts[0].name='  轮廓  ';assert.equal(parse(p,source()).subject,'图形');assert.equal(parse(p,source()).parts[0].name,'轮廓');
  for(const value of ['', '  ',true,'字'.repeat(161)])reject({...plan(),subject:value});
  for(const value of ['', '  ',true,'字'.repeat(81)]){const p=plan();p.parts[0].name=value;reject(p);}
  for(const field of ['preserve','uncertain'])for(const value of ['', ' ',true,'字'.repeat(161)]){const p=plan();if(field==='preserve')p.parts[0].preserve=[value];else p.uncertain=[value];reject(p);}
  assert.equal(parse({...plan(),subject:'鸟'.repeat(160)},source()).subject.length,160);
  assert.equal([...parse({...plan(),subject:'🐦'.repeat(160)},source()).subject].length,160);
});
test('数组预算边界完整接收，超预算整单拒绝且原输入保留',()=>{
  const p=plan();p.parts=Array.from({length:8},(_,i)=>part('部件'+i));p.parts[0].preserve=Array(6).fill('保留可见形状');p.uncertain=Array(8).fill('未核细节');const before=structuredClone(p);
  assert.equal(parse(p,source()).parts.length,8);assert.deepEqual(p,before);
  reject({...p,parts:[...p.parts,part('第九件')]});reject({...p,uncertain:[...p.uncertain,'第九项']});
  const q=plan();q.parts[0].preserve=Array(7).fill('细节');reject(q);q.parts[0].preserve=true;reject(q);
});
test('JSON解析失败、代码围栏和超raw预算均不猜测修复',()=>{
  for(const text of ['','{','{"subject":true}',JSON.stringify(plan())+'tail','```json\n'+JSON.stringify(plan())+'\n```',' '.repeat(32769)])reject(text);
});
test('固定模型schema只描述紧凑输入，解析输出始终partial',()=>{
  assert.equal(schema.type,'object');assert.equal(schema.additionalProperties,false);assert.deepEqual([...schema.required].sort(),['parts','subject','uncertain']);
  assert.deepEqual(Object.keys(schema.properties).sort(),['parts','subject','uncertain']);
  assert.equal(schema.properties.parts.maxItems,8);assert.equal(schema.properties.parts.items.additionalProperties,false);
  assert.equal(schema.properties.parts.items.properties.preserve.maxItems,6);assert.equal(schema.properties.uncertain.maxItems,8);
  assert.equal(typeof system,'string');assert.ok(system.length>0);assert.equal(parse(plan(),source()).coverage,'partial');
});
test('两个不同部件的坏bbox错误分别准确指向各自索引',()=>{
  const messages=[];
  for(const index of [0,1]){
    const p=plan();p.parts=[part('部件甲'),part('部件乙')];p.parts[index].bbox=[.5,0,.5,1];
    assert.throws(()=>parse(p,source()),error=>{messages.push(error.message);return true;});
  }
  for(const index of [0,1])assert.ok(messages[index].includes(`parts[${index}].bbox`),JSON.stringify(messages));
  assert.notEqual(messages[0],messages[1]);
});
test('source的非法值或缺失字段分别定位hash和两个尺寸',()=>{
  for(const [field,value] of [['hash','bad'],['width',0],['height',false]]){
    assert.throws(()=>parse(plan(),{...source(),[field]:value}),error=>error.message.includes(`source.${field}`));
    const s=source();delete s[field];assert.throws(()=>parse(plan(),s),error=>error.message.includes(`source.${field}`));
  }
});
test('部件name和preserve错误保留部件与元素索引',()=>{
  for(const [field,value,want] of [['name',false,'parts[1].name'],['preserve',true,'parts[1].preserve'],['preserve',['可见轮廓',false],'parts[1].preserve[1]']]){
    const p=plan();p.parts=[part('甲'),part('乙')];p.parts[1][field]=value;
    assert.throws(()=>parse(p,source()),error=>error.message.includes(want));
  }
  for(const field of ['name','bbox','preserve']){
    const p=plan();p.parts=[part('甲'),part('乙')];delete p.parts[1][field];
    assert.throws(()=>parse(p,source()),error=>error.message.includes(`parts[1].${field}`));
  }
});
test('uncertain的数组错误和元素错误携带准确路径',()=>{
  assert.throws(()=>parse({...plan(),uncertain:false},source()),error=>error.message.includes('uncertain'));
  assert.throws(()=>parse({...plan(),uncertain:['可见细节待核','遮挡待核',false]},source()),error=>error.message.includes('uncertain[2]'));
});
console.log(`${rows.filter(r=>r.passed).length}/${rows.length}项通过`);
if(process.argv.includes('--json'))console.log(JSON.stringify({scope:'真实解析模块，无模型/图像/界面调用',rows},null,2));
if(rows.some(row=>!row.passed))process.exitCode=1;

// 用真实项目依赖解析候选两份TS；只读覆盖避免复制白名单以外源码或写主工作区。
const projectArg=process.argv.find(arg=>arg.startsWith('--typecheck-project='));
if(projectArg){
  const project=path.resolve(projectArg.slice('--typecheck-project='.length)),main=path.dirname(project);
  const key=value=>path.resolve(value).replaceAll('\\','/').toLowerCase();
  const overlay=new Map([
    [key(path.join(main,'src/core/types.ts')),await fs.readFile(path.join(root,'src/core/types.ts'),'utf8')],
    [key(path.join(main,'src/core/vectorRebuild/structurePlan.ts')),sourceText],
  ]);
  const config=ts.readConfigFile(project,ts.sys.readFile);
  if(config.error)throw Error(ts.flattenDiagnosticMessageText(config.error.messageText,'\n'));
  const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,main,{noEmit:true,incremental:false},project);
  const host=ts.createCompilerHost(parsed.options),read=host.readFile,fileExists=host.fileExists,getSourceFile=host.getSourceFile;
  host.readFile=file=>overlay.get(key(file))??read(file);
  host.fileExists=file=>overlay.has(key(file))||fileExists(file);
  host.getSourceFile=(file,languageVersion,onError,shouldCreateNewSourceFile)=>{
    const contents=overlay.get(key(file));
    return contents===undefined?getSourceFile(file,languageVersion,onError,shouldCreateNewSourceFile):ts.createSourceFile(file,contents,languageVersion,true);
  };
  host.writeFile=()=>{throw Error('无输出类型检查不得写文件');};
  const names=[...new Set([...parsed.fileNames,path.join(main,'src/core/vectorRebuild/structurePlan.ts')])];
  const program=ts.createProgram(names,parsed.options,host);
  const diagnostics=[...parsed.errors,...ts.getPreEmitDiagnostics(program)];
  if(diagnostics.length){console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics,{getCurrentDirectory:()=>main,getCanonicalFileName:file=>file,getNewLine:()=> '\n'}));process.exitCode=1;}
  console.log(JSON.stringify({check:'TypeScript compiler API full-project candidate overlay',typescript:ts.version,project,noEmit:true,overlayFiles:2,diagnostics:diagnostics.length}));
}
