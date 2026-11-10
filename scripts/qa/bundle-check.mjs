/** 只还原打包参数，不执行测试模块、断言、浏览器回调或模型调用。 */
import ts from 'typescript';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,dirname,join,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {linkVite} from './bundle-vite.mjs';
import {testFile} from './p18-integ-discovery.mjs';

const printer=ts.createPrinter(),slash=s=>s.replaceAll('\\','/');
const inside=(root,file)=>{const rel=relative(root,file);return !isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..\\')&&!rel.startsWith('../');};
const isFunction=n=>!!n&&(ts.isFunctionDeclaration(n)||ts.isFunctionExpression(n)||ts.isArrowFunction(n)||ts.isMethodDeclaration(n));
async function localModule(root,file,name){
 if(!name.startsWith('.')&&!name.startsWith('/'))return;
 const base=name.startsWith('/')?resolve(root,'.'+name):resolve(dirname(file),name);
 if(!inside(root,base))return;
 for(const candidate of [base,base+'.mjs',base+'.js',base+'/index.mjs'])if((await stat(candidate).catch(()=>undefined))?.isFile())return slash(candidate);
}

/** TypeScript 仅用于语法和词法绑定；不会对产品做类型检查。 */
export async function collectBundleProbes(root,entry){
 const texts=new Map(),imports=new Map();
 async function load(file){
  if(texts.has(file))return;texts.set(file,await readFile(file,'utf8'));const ast=ts.createSourceFile(file,texts.get(file),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),map=new Map();imports.set(file,map);
  const names=new Set();const importsIn=node=>{if(ts.isImportDeclaration(node)&&ts.isStringLiteralLike(node.moduleSpecifier))names.add(node.moduleSpecifier.text);if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&ts.isStringLiteralLike(node.arguments[0]))names.add(node.arguments[0].text);ts.forEachChild(node,importsIn);};importsIn(ast);
  for(const name of names){const target=await localModule(root,file,name);if(target&&!target.includes('/node_modules/')){map.set(name,target);if(/\.m?js$/.test(target))await load(target);}}
 }
 await load(slash(resolve(root,testFile(entry))));
 const options={allowJs:true,noLib:true,noResolve:true,target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext};
 const host=ts.createCompilerHost(options);host.getSourceFile=(file,language)=>texts.has(slash(file))?ts.createSourceFile(slash(file),texts.get(slash(file)),language,true,ts.ScriptKind.JS):undefined;
 const program=ts.createProgram([...texts.keys()],options,host),checker=program.getTypeChecker(),sources=new Map([...texts.keys()].map(file=>[file,program.getSourceFile(file)])),probes=[],vite=[],writes=[],limitations=[],symbolIds=new WeakMap();let nextSymbol=0;
 const symbolId=sym=>{if(!symbolIds.has(sym))symbolIds.set(sym,++nextSymbol);return symbolIds.get(sym);};
 const symbol=node=>checker.getSymbolAtLocation(node);
 function declaredFunction(node){
  if(!node)return;
  if(ts.isVariableDeclaration(node)&&node.initializer&&isFunction(node.initializer))return node.initializer;
  if(isFunction(node))return node;
 }
 function imported(node){
  let declaration=node;
  while(declaration&&!ts.isImportDeclaration(declaration))declaration=declaration.parent;
  if(!declaration)return;
  const file=declaration.getSourceFile().fileName,name=declaration.moduleSpecifier.text,target=imports.get(file)?.get(name);
  let exported=ts.isImportSpecifier(node)?node.propertyName?.text??node.name.text:ts.isImportClause(node)?'default':'*';
  return {name,target,exported};
 }
 function targetFunction(expression){
  if(!ts.isIdentifier(expression))return;
  const decl=symbol(expression)?.valueDeclaration??symbol(expression)?.declarations?.[0];
  if(!decl)return;
  let info=ts.isImportSpecifier(decl)?imported(decl):undefined;
  if(ts.isBindingElement(decl)){let variable=decl;while(variable&&!ts.isVariableDeclaration(variable))variable=variable.parent;let init=variable?.initializer;if(init&&ts.isAwaitExpression(init))init=init.expression;if(init&&ts.isCallExpression(init)&&init.expression.kind===ts.SyntaxKind.ImportKeyword&&ts.isStringLiteralLike(init.arguments[0]))info={target:imports.get(decl.getSourceFile().fileName)?.get(init.arguments[0].text),exported:decl.propertyName?.getText()??decl.name.getText()};}
  if(info){
   const source=sources.get(info?.target);
   for(const statement of source?.statements??[]){
    if(ts.isFunctionDeclaration(statement)&&statement.name?.text===info.exported)return statement;
    if(ts.isVariableStatement(statement))for(const d of statement.declarationList.declarations)if(ts.isIdentifier(d.name)&&d.name.text===info.exported)return declaredFunction(d);
   }
  }
  return declaredFunction(decl);
 }
 function makeCode(expression,context){
  const definitions=[],variables=new Map(),parameters=new Set();let counter=0;
  const print=node=>printer.printNode(ts.EmitHint.Unspecified,node,node.getSourceFile());
  function nameFor(sym,ctx){const key=symbolId(sym)+':'+ctx.id;if(!variables.has(key))variables.set(key,'__qa'+counter++);return variables.get(key);}
  function value(node,ctx){
   const transformed=ts.transform(node,[transform=>{
    const visit=current=>{
     if(ts.isFunctionDeclaration(current))return ts.visitEachChild(ts.factory.createFunctionExpression(current.modifiers?.filter(m=>m.kind===ts.SyntaxKind.AsyncKeyword),current.asteriskToken,current.name,current.typeParameters,current.parameters,current.type,current.body),visit,transform);
     if(ts.isMetaProperty(current))return ts.factory.createMetaProperty(current.keywordToken,current.name);
     if(ts.isPropertyAccessExpression(current)&&ts.isMetaProperty(current.expression)&&current.name.text==='url')return ts.factory.createStringLiteral(pathToFileURL(current.getSourceFile().fileName).href);
     if(ts.isIdentifier(current)){
      // 对象键、属性名和函数内部声明保留；简写属性单独展开。
      if(ts.isPropertyAccessExpression(current.parent)&&current.parent.name===current||ts.isPropertyAssignment(current.parent)&&current.parent.name===current||ts.isMethodDeclaration(current.parent)&&current.parent.name===current)return current;
      const sym=ts.isShorthandPropertyAssignment(current.parent)?checker.getShorthandAssignmentValueSymbol(current.parent):symbol(current),decl=sym?.valueDeclaration??sym?.declarations?.[0];
      if(decl&&decl.getSourceFile()===node.getSourceFile()&&decl.pos>=node.pos&&decl.end<=node.end)return current;
      if(decl){const replacement=reference(sym,decl,ctx);if(replacement){if(ts.isShorthandPropertyAssignment(current.parent))return current;return ts.factory.createIdentifier(replacement);}}
     }
     if(ts.isShorthandPropertyAssignment(current)){const sym=checker.getShorthandAssignmentValueSymbol(current),decl=sym?.valueDeclaration??sym?.declarations?.[0];if(decl&&!(decl.getSourceFile()===node.getSourceFile()&&decl.pos>=node.pos&&decl.end<=node.end)){const replacement=reference(sym,decl,ctx);if(replacement)return ts.factory.createPropertyAssignment(current.name,ts.factory.createIdentifier(replacement));}}
     return ts.visitEachChild(current,visit,transform);
    };return visit;
   }]);
   const text=print(transformed.transformed[0]);transformed.dispose();return text;
  }
  // 只读还原必须覆盖初始化后的补桩；无法还原时明确留空，不能拿旧桩虚报缺导出。
  function hasLaterPropertyWrite(sym,variable){
   const scopes=[];for(let node=expression.parent;node;node=node.parent)if(node.statements)scopes.push(node);
   const statements=new Set(scopes.flatMap(scope=>[...scope.statements]).filter(node=>node.pos>=variable.end&&node.end<=expression.pos));
   const owns=node=>{while(node&&(ts.isPropertyAccessExpression(node)||ts.isElementAccessExpression(node)||ts.isParenthesizedExpression(node)))node=node.expression;return !!node&&ts.isIdentifier(node)&&symbol(node)===sym;};
   for(const statement of statements){
    if(!ts.isExpressionStatement(statement)&&!ts.isForOfStatement(statement)&&!ts.isForStatement(statement)&&!ts.isIfStatement(statement))continue;
    let written=false;const inspect=node=>{
     if(isFunction(node))return;
     if(ts.isBinaryExpression(node)&&node.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&node.operatorToken.kind<=ts.SyntaxKind.LastAssignment&&owns(node.left))written=true;
     if(ts.isDeleteExpression(node)&&owns(node.expression))written=true;
     if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.expression.expression.getText()==='Object'&&node.expression.name.text==='assign'&&owns(node.arguments[0]))written=true;
     ts.forEachChild(node,inspect);
    };inspect(statement);if(written)return true;
   }return false;
  }
  function reference(sym,decl,ctx){
   if(['build','buildSync'].includes(sym.name)&&(ts.isImportSpecifier(decl)||ts.isBindingElement(decl)))return '__qaBundleBuild';
   const key=symbolId(sym)+':'+ctx.id;if(variables.has(key))return variables.get(key);
   if(ts.isImportSpecifier(decl)||ts.isImportClause(decl)||ts.isNamespaceImport(decl)){
    const info=imported(decl),name=nameFor(sym,ctx);
    if(info.target){
     const source=sources.get(info.target);let definition;
     for(const statement of source?.statements??[]){if(ts.isFunctionDeclaration(statement)&&statement.name?.text===info.exported)definition=statement;if(ts.isVariableStatement(statement))definition??=statement.declarationList.declarations.find(d=>ts.isIdentifier(d.name)&&d.name.text===info.exported);}
     if(!definition)throw Error('不能静态还原辅助导出 '+info.exported+'（'+info.target+'）');
     const init=ts.isVariableDeclaration(definition)?definition.initializer:definition;
     definitions.push('const '+name+' = '+value(init,{...ctx,id:info.target,bindings:new Map()})+';');return name;
    }
    if(!info.name.startsWith('node:')&&!['esbuild','typescript','@vitejs/plugin-react'].includes(info.name))throw Error('构建参数需要加载外部辅助库 '+info.name);
    const spec=info.name.startsWith('node:')?info.name:pathToFileURL(createRequire(pathToFileURL(decl.getSourceFile().fileName)).resolve(info.name)).href;
    definitions.push('const '+name+' = (await import('+JSON.stringify(spec)+'))'+(info.exported==='*'?'':info.exported==='default'?'.default':'['+JSON.stringify(info.exported)+']')+';');return name;
   }
   let param=decl;while(param&&!ts.isParameter(param)&&!isFunction(param))param=param.parent;
   if(param&&ts.isParameter(param)){
    const owner=param.parent,binding=ctx.bindings.get(owner),index=owner.parameters.indexOf(param),actual=binding?.args[index],from=binding?.caller??ctx;
    const paramKey=param.getSourceFile().fileName+':'+param.pos+':'+ctx.id;
    if(parameters.has(paramKey))return nameFor(sym,ctx);parameters.add(paramKey);
    const names=[];const gather=n=>{if(ts.isIdentifier(n))names.push(n);else if(ts.isObjectBindingPattern(n)||ts.isArrayBindingPattern(n))for(const e of n.elements)if(ts.isBindingElement(e))gather(e.name);};gather(param.name);
    for(const id of names)nameFor(symbol(id),ctx);
    let supplied=actual?value(actual,from):param.initializer?value(param.initializer,ctx):undefined;
    if(supplied===undefined)throw Error('动态参数没有可用实参：'+param.name.getText());
    if(actual&&param.initializer)supplied='('+supplied+' ?? '+value(param.initializer,ctx)+')';
    const bindingText=print(param.name).replace(/\b[A-Za-z_$][\w$]*\b/g,(token,offset)=>{const id=names.find(n=>n.text===token);if(!id)return token;const renamed=nameFor(symbol(id),ctx);return ts.isObjectBindingPattern(param.name)&&names.some(n=>n.text===token&&ts.isBindingElement(n.parent)&&!n.parent.propertyName)?token+':'+renamed:renamed;});
    definitions.push('const '+bindingText+' = '+supplied+';');return nameFor(sym,ctx);
   }
   if(ts.isVariableDeclaration(decl)||ts.isBindingElement(decl)){
    let variable=decl;while(variable&&!ts.isVariableDeclaration(variable))variable=variable.parent;
    if(!variable?.initializer)throw Error('构建参数没有初始化值 '+sym.name);
    // 构建设置不允许启动外部进程、网络或浏览器。函数体只在 esbuild 插件内被调用。
    let runtimeResource=false;
    const inspectResource=node=>{if(isFunction(node))return;if(ts.isCallExpression(node)||ts.isNewExpression(node)){const name=ts.isIdentifier(node.expression)?node.expression.text:ts.isPropertyAccessExpression(node.expression)?node.expression.name.text:'';if(/^(?:spawn|spawnSync|execFile|execFileSync|execSync|fetch|createServer|launch|realJob|fixture|mkdtemp|mkdtempSync|Worker|SharedWorker)$/.test(name))runtimeResource=true;}ts.forEachChild(node,inspectResource);};inspectResource(variable.initializer);
    if(runtimeResource)throw Error('构建参数依赖运行时资源：'+sym.name);
    if(hasLaterPropertyWrite(sym,variable))throw Error('构建参数在初始化后有无法静态还原的写入：'+sym.name);
    const name=nameFor(sym,ctx),init=value(variable.initializer,ctx);
    if(ts.isIdentifier(variable.name)){
     definitions.push('const '+name+' = '+init+';');
     let lexical=variable.parent;while(lexical&&!lexical.statements)lexical=lexical.parent;
     for(const statement of lexical?.statements??variable.getSourceFile().statements){
      if(statement.pos<variable.end||statement.end>expression.pos||!ts.isForOfStatement(statement)&&!ts.isForStatement(statement)&&!ts.isExpressionStatement(statement))continue;
      let mutates=false;const inspect=n=>{if(isFunction(n))return;if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&ts.isIdentifier(n.expression.expression)&&symbol(n.expression.expression)===sym&&['set','add','push'].includes(n.expression.name.text))mutates=true;ts.forEachChild(n,inspect);};inspect(statement);
      if(mutates){if(/\b(?:assert|writeFile|copyFile|execFile|spawn|build)\s*[.(]/.test(statement.getText()))throw Error('构建参数在测试执行中改变：'+sym.name);definitions.push(value(statement,ctx));}
     }
    }
    else definitions.push('const '+name+' = ('+init+')['+JSON.stringify(ts.isBindingElement(decl)?decl.propertyName?.getText()??sym.name:sym.name)+'];');
    return name;
   }
   if(ts.isFunctionDeclaration(decl)){const name=nameFor(sym,ctx);definitions.push('const '+name+' = '+value(decl,ctx)+';');return name;}
  }
  const result=value(expression,context);return definitions.join('\n')+'\nreturn ('+result+');';
 }
 const visitedModules=new Set();let contextId=0;
 function argumentCondition(node){
  if(ts.isParenthesizedExpression(node))return argumentCondition(node.expression);
  if(node.kind===ts.SyntaxKind.TrueKeyword)return true;if(node.kind===ts.SyntaxKind.FalseKeyword)return false;
  if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.expression.name.text==='includes'&&node.expression.expression.getText()==='process.argv'&&ts.isStringLiteralLike(node.arguments[0]))return false;
  if(ts.isPrefixUnaryExpression(node)&&node.operator===ts.SyntaxKind.ExclamationToken){const value=argumentCondition(node.operand);return value===undefined?undefined:!value;}
  if(ts.isBinaryExpression(node)){const left=argumentCondition(node.left),right=argumentCondition(node.right);if(node.operatorToken.kind===ts.SyntaxKind.BarBarToken)return left===true||right===true?true:left===false&&right===false?false:undefined;if(node.operatorToken.kind===ts.SyntaxKind.AmpersandAmpersandToken)return left===false||right===false?false:left===true&&right===true?true:undefined;}
 }
 function moduleWrite(node,seen=new Set()){
  if(/\.(?:html|[cm]?[jt]sx?)["'`]/.test(node.getText()))return true;
  if(ts.isIdentifier(node)){const decl=symbol(node)?.valueDeclaration;if(decl&&ts.isVariableDeclaration(decl)&&decl.initializer&&!seen.has(decl)){seen.add(decl);return moduleWrite(decl.initializer,seen);}}
  return false;
 }
 function scan(node,context,stack=new Set()){
  if(!node)return;
  if(ts.isFunctionDeclaration(node))return;
  if(ts.isIfStatement(node)){const condition=argumentCondition(node.expression);if(condition!==undefined){scan(condition?node.thenStatement:node.elseStatement,context,stack);return;}}
  if(ts.isCallExpression(node)){
   const name=ts.isIdentifier(node.expression)?node.expression.text:ts.isPropertyAccessExpression(node.expression)?node.expression.name.text:'';
   const own=targetFunction(node.expression);
   if(['build','buildSync'].includes(name)&&!own&&node.arguments[0]){
    const file=node.getSourceFile().fileName,line=node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line+1;
    try{probes.push({file:slash(relative(root,file)),line,code:makeCode(node.arguments[0],context)});}catch(error){limitations.push({file:slash(relative(root,file)),line,reason:error.message});}
   }else if(name==='createServer'&&node.arguments[0]&&ts.isObjectLiteralExpression(node.arguments[0])){
    const properties=node.arguments[0].properties.filter(p=>ts.isPropertyAssignment(p)&&['root','plugins','esbuild','resolve'].includes(p.name.getText().replaceAll(/["']/g,'')));
    const file=node.getSourceFile().fileName,line=node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line+1;
    try{const expression=ts.factory.updateObjectLiteralExpression(node.arguments[0],properties);expression.parent=node.arguments[0].parent;vite.push({file:slash(relative(root,file)),line,contextId:context.id,code:makeCode(expression,context)});}catch(error){limitations.push({file:slash(relative(root,file)),line,reason:'Vite 配置不能静态还原：'+error.message});}
   }else if(['writeFile','writeFileSync'].includes(name)&&node.arguments.length>=2&&moduleWrite(node.arguments[0])){
    const file=node.getSourceFile().fileName,line=node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line+1;
    try{writes.push({file:slash(relative(root,file)),line,contextId:context.id,path:makeCode(node.arguments[0],context),code:makeCode(node.arguments[1],context)});}catch(error){limitations.push({file:slash(relative(root,file)),line,reason:'生成入口不能静态还原：'+error.message});}
   }else{
    const target=own;
    if(target&&!stack.has(target)){
     const next={id:++contextId,bindings:new Map(context.bindings)},active=new Set(stack);next.bindings.set(target,{args:[...node.arguments],caller:context});active.add(target);scan(target.body,next,active);
    }
   }
  }
  ts.forEachChild(node,child=>scan(child,context,stack));
 }
 function scanModule(file){if(visitedModules.has(file)||/\/(?:run-p13-integ|qa\/(?:bundle-check|deps-hook|cache-fingerprint|p13-integ-policy))\.mjs$/.test(file))return;visitedModules.add(file);for(const target of imports.get(file)?.values()??[])if(sources.has(target))scanModule(target);scan(sources.get(file),{id:++contextId,bindings:new Map()});}
 scanModule(slash(resolve(root,testFile(entry))));
 if(entry.startsWith('src/')&&entry.endsWith('.test.ts'))probes.push({file:entry,line:1,code:'return '+JSON.stringify({entryPoints:[entry],bundle:true,write:false,format:'esm',platform:'node',packages:'external',define:{'import.meta.env':'{}'},loader:{'.md':'text'}})+';'});
 const html=new Set();for(const [file,text]of texts)for(const match of text.matchAll(/(?:\/|\.\/)?(scripts\/qa\/[\w./-]+\.html)/g))html.add(match[1]);
 return {probes:[...new Map(probes.map(p=>[p.file+':'+p.line+':'+p.code,p])).values()],vite,writes,limitations,html:[...html],files:[...texts.keys()].map(file=>slash(relative(root,file)))};
}

export async function checkBundleProbes(plan,{onResult=()=>{},inject,writeReports=true}={}){
 const started=Date.now(),rows=[],queue=[...new Set(plan.tests.map(t=>(t.baseScript??t.script).split('#')[0]))],require=createRequire(pathToFileURL(join(plan.root,'package.json'))),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor,builds=new Map();
 async function check(script){
  const at=Date.now();let details;
  try{details=await collectBundleProbes(plan.root,script);}catch(error){const row={script,status:'failed',checked:0,errors:[{error:'预检入口解析失败：'+error.message}],limitations:[],inputs:[],elapsedMs:Date.now()-at};rows.push(row);onResult(row);return;}
  const errors=[],unsupported=[...details.limitations],inputs=new Set();let checked=0;
  const context={...process,argv:[process.execPath,resolve(plan.root,testFile(script))],env:{...process.env},cwd:()=>plan.root};
  const evaluate=code=>new AsyncFunction('process','__qaBundleBuild',code)(context,options=>build({...options,absWorkingDir:options.absWorkingDir??plan.root,write:false,logLevel:'silent'}));
  for(const probe of details.probes){
   let options;try{options=await evaluate(probe.code);}catch(error){unsupported.push({file:probe.file,line:probe.line,reason:'构建参数还原失败：'+error.message});continue;}
   if(!options||typeof options!=='object'||!('stdin'in options||'entryPoints'in options)){unsupported.push({file:probe.file,line:probe.line,reason:'此 build 不是可识别的 esbuild 入口'});continue;}
   try{
    const plugins=[...options.plugins??[]];
    if(inject)plugins.unshift({name:'momo-qa-fault-injection',setup(b){b.onLoad({filter:/\.[cm]?[jt]sx?$/},async a=>{if(slash(relative(plan.root,a.path))!==inject.path)return;return {contents:(await readFile(a.path,'utf8'))+'\n'+inject.source,loader:a.path.endsWith('x')?'tsx':'ts',resolveDir:dirname(a.path)};});}});
    const key=probe.code+(probe.code.includes('process.argv')?script:'');if(!builds.has(key))builds.set(key,build({...options,absWorkingDir:options.absWorkingDir??plan.root,write:false,metafile:true,logLevel:'silent',plugins}));
    const result=await builds.get(key);checked++;for(const file of Object.keys(result.metafile.inputs))inputs.add(file);
   }catch(error){const first=error.errors?.[0];errors.push({file:probe.file,line:probe.line,error:first?.text??error.message,location:first?.location});}
  }
  const virtual=new Map(),owners=new Map();
  for(const write of details.writes)try{const path=resolve(plan.root,await evaluate(write.path));if(!inside(plan.root,path))throw Error('生成入口在工作区外');virtual.set(slash(path),String(await evaluate(write.code)));owners.set(slash(path),write.contextId);}catch(error){unsupported.push({file:write.file,line:write.line,reason:'生成入口参数还原失败：'+error.message});}
  const htmlFiles=[...new Set([...details.html.map(file=>resolve(plan.root,file)),...[...virtual.keys()].filter(file=>file.endsWith('.html'))])];
  const modules=[];
  for(const html of htmlFiles){
   try{
    const path=resolve(plan.root,html),text=virtual.get(slash(path))??await readFile(path,'utf8');
    for(const match of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)){
     if(!/type=["']module["']/.test(match[1]))continue;
     const src=match[1].match(/\bsrc=["']([^"']+)["']/)?.[1];
     modules.push({path:src?(src.startsWith('/')?resolve(plan.root,'.'+src):resolve(dirname(path),src)):path+'.inline.js',contextId:owners.get(slash(path)),...(src?{}:{source:match[2]})});
    }
   }catch(error){unsupported.push({file:slash(relative(plan.root,html)),reason:'Vite 静态入口不可读：'+error.message});}
  }
  if(details.vite.length||modules.length){
   const configs=details.vite.length?details.vite:[{file:script,code:'return {};'}];
   for(const probe of configs){
    let options;try{options=await evaluate(probe.code);}catch(error){unsupported.push({file:probe.file,line:probe.line,reason:'Vite 配置还原失败：'+error.message});continue;}
    const entries=modules.length?modules.filter(m=>m.contextId===undefined||m.contextId===probe.contextId):[...virtual.keys()].filter(file=>/\.[jt]sx?$/.test(file)&&owners.get(file)===probe.contextId).map(path=>({path}));
    if(!entries.length){unsupported.push({file:probe.file,line:probe.line,reason:'Vite 入口动态生成，不能静态还原'});continue;}
    const missing=[];for(const module of entries)if(module.source===undefined&&!virtual.has(slash(module.path))&&!await stat(module.path).catch(()=>undefined))missing.push(module.path);
    if(missing.length){unsupported.push({file:probe.file,line:probe.line,reason:'Vite 入口尚未生成：'+missing.map(p=>slash(relative(plan.root,p))).join('、')});continue;}
    try{
     const entry=slash(join(plan.cache,'bundle-check',script+'.entry.js'));
     for(const module of entries)if(module.source!==undefined)virtual.set(slash(module.path),module.source);
     virtual.set(entry,entries.map(m=>'import '+JSON.stringify(slash(m.path))+';').join('\n'));
     const key='vite:'+probe.code+JSON.stringify([...virtual]);if(!builds.has(key))builds.set(key,linkVite({build,root:plan.root,entry,virtual,options,inject}));
     const result=await builds.get(key);checked++;for(const file of result.files)if(inside(plan.root,file))inputs.add(slash(relative(plan.root,file)));
    }catch(error){const first=error.errors?.[0];errors.push({file:probe.file,line:probe.line,error:first?.text??error.message,location:first?.location??error.loc});}
   }
  }
  const row={script,status:errors.length?'failed':checked?'passed':'unsupported',checked,errors,limitations:unsupported,inputs:[...inputs].sort(),elapsedMs:Date.now()-at};rows.push(row);onResult(row);
 }
 // 还原与构建均不占浏览器，不启动端口；按全速总槽并行。
 await Promise.all(Array.from({length:plan.concurrency.jobs},async()=>{while(queue.length)await check(queue.shift());}));
 rows.sort((a,b)=>a.script.localeCompare(b.script));
 const summary={mode:'bundle-check',speed:plan.speed,concurrency:plan.concurrency,elapsedMs:Date.now()-started,passed:rows.filter(r=>r.status==='passed').length,failed:rows.filter(r=>r.status==='failed').length,unsupported:rows.filter(r=>r.status==='unsupported').length,partial:rows.filter(r=>r.status==='passed'&&r.limitations.length).length,results:rows,exitCode:rows.some(r=>r.status==='failed')?1:0,note:'预检只链接静态可还原的打包入口，动态参数/生成的Vite入口明确列为未覆盖；不等同产品回归。'};
 if(writeReports){const dir=join(plan.evidence,'bundle-check');await mkdir(dir,{recursive:true});await writeFile(join(dir,'summary.json'),JSON.stringify(summary,null,2));}
 return summary;
}
