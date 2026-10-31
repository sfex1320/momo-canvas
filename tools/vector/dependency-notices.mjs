// 从固定Cargo.lock解析实际Windows依赖与许可；不写全局环境，不下载模型。
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url));
// 精确本地私有组件身份；不据此授予或推定任何开源许可。
const FIRST_PARTY_MANIFESTS=Object.freeze({
 'native-bright-island-band-generator':Object.freeze({'0.0.0':'worker/vendor/bright-island-generator/Cargo.toml','0.0.1':'worker/vendor/measured-island-generator/Cargo.toml'}),
 'native-finite-band-width':Object.freeze({'0.0.0':'worker/vendor/bright-island-generator/vendor/width/Cargo.toml'}),
 'momo-island-band-proposal':Object.freeze({'0.0.0':'worker/vendor/band-partition/Cargo.toml','0.0.1':'worker/vendor/measured-band-partition/Cargo.toml'}),
 'momo-overlay-topology-probe':Object.freeze({'0.0.0':'worker/vendor/band-partition/vendor/edge-overlay/Cargo.toml'}),
});
const FIXED_LICENSE_DATA_SHA256='847bb88eab9f8da7df5d0b2a9fd0590ced5d39e8ab7f366900c219e37c367117';
const hashBytes=bytes=>createHash('sha256').update(bytes).digest('hex');
function samePath(a,b){return process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b);}
async function noLinkAncestors(value){
 let current=path.resolve(value);
 for(;;){const info=await fs.lstat(current);if(info.isSymbolicLink())throw Error(`许可来源路径不允许链接或junction：${current}`);const parent=path.dirname(current);if(parent===current)break;current=parent;}
}
async function ordinaryBytes(file,maxBytes=64*1024*1024){
 await noLinkAncestors(file);const info=await fs.lstat(file);
 if(!info.isFile()||info.size>maxBytes)throw Error('许可来源必须为预算内普通文件');
 const bytes=await fs.readFile(file);if(bytes.length!==info.size||bytes.length>maxBytes)throw Error('许可来源读取期间变化或超预算');return bytes;
}
function metadataField(pkg,key){
 const field=Object.getOwnPropertyDescriptor(pkg,key);
 if(!field||!Object.hasOwn(field,'value'))throw Error('Cargo组件身份必须是自有静态数据属性，不能使用动态getter');
 return field.value;
}
export async function inspectFirstParty(pkg,baseDir=dir){
 const name=metadataField(pkg,'name');
 if(typeof name!=='string')throw Error('本地组件名称必须是原始字符串，不能借用私有组件身份');
 if(!Object.hasOwn(FIRST_PARTY_MANIFESTS,name))return null;
 const versions=FIRST_PARTY_MANIFESTS[name];const version=metadataField(pkg,'version');
 if(typeof version!=='string'||!Object.hasOwn(versions,version))throw Error(`本地私有组件身份/版本不一致：${name}`);
 const source=metadataField(pkg,'source'),publish=metadataField(pkg,'publish'),license=metadataField(pkg,'license'),licenseFile=metadataField(pkg,'license_file');
 if(source!==null||!Array.isArray(publish)||publish.length!==0||license!==null||licenseFile!==null)throw Error(`本地私有组件身份/发布或许可声明不一致：${name}`);
 const relative=versions[version];
 const expected=path.resolve(baseDir,relative);const supplied=metadataField(pkg,'manifest_path');
 if(typeof supplied!=='string'||!path.isAbsolute(supplied)||path.normalize(supplied)!==supplied||!samePath(supplied,expected))throw Error(`本地私有组件manifest不在规范固定路径：${name}`);
 await noLinkAncestors(expected);await noLinkAncestors(supplied);
 if(!samePath(await fs.realpath(expected),expected)||!samePath(await fs.realpath(supplied),expected))throw Error(`本地私有组件realpath不一致：${name}`);
 await ordinaryBytes(expected);
 const root=path.dirname(expected);const files={};let count=0,totalBytes=0;
 async function scan(directory,prefix=''){
  await noLinkAncestors(directory);
  const entries=(await fs.readdir(directory,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  for(const entry of entries){
   const rel=prefix+entry.name;const file=path.join(directory,entry.name);const info=await fs.lstat(file);
   if(info.isSymbolicLink())throw Error(`本地私有组件源码不允许链接：${rel}`);
   if(info.isDirectory())await scan(file,rel+'/');
   else if(info.isFile()){
    if(++count>4000||info.size>64*1024*1024-totalBytes)throw Error('本地私有组件源码哈希预算');
    const bytes=await ordinaryBytes(file,64*1024*1024-totalBytes);totalBytes+=bytes.length;
    files[rel]={sha256:hashBytes(bytes),bytes:bytes.length};
   }else throw Error(`本地私有组件源码含非普通文件：${rel}`);
  }
 }
 await scan(root);
 if(!files['Cargo.toml']||!files['src/lib.rs'])throw Error('本地私有组件缺少必需源码');
 return {name,version,source:null,publish:false,manifest:relative,kind:'project-private-local-component',licenseDeclaration:null,ownershipNote:'本项目本地研究/集成组件；未据此声明MIT或其他开源许可。其第三方依赖及参考代码仍分别核验和列示。',sourceFiles:files,sourceBytes:totalBytes,sourceTreeSha256:hashBytes(Buffer.from(JSON.stringify(files)))};
}
export async function fixedOfficialLicense(pkg,baseDir=dir){
 if(!((pkg.name==='i_key_sort'&&pkg.version==='0.11.0')||(pkg.name==='i_overlay'&&pkg.version==='9.0.0')))return null;
 const dataPath=path.join(baseDir,'worker/licenses/registry-missing-license/SOURCES.json');
 const dataBytes=await ordinaryBytes(dataPath,64*1024);
 if(hashBytes(dataBytes)!==FIXED_LICENSE_DATA_SHA256)throw Error('固定官方补充许可来源清单变化');
 const source=JSON.parse(dataBytes);if(source.schemaVersion!==1||source.entries?.length!==2)throw Error('固定官方许可清单结构不合法');
 const item=source.entries.find(v=>v.name===pkg.name&&v.version===pkg.version);
 if(!item||pkg.source!==item.source||pkg.repository!==item.repository||pkg.license!==item.declaredLicense)throw Error('固定官方许可包身份/声明不一致');
 const packageDir=path.dirname(pkg.manifest_path);await noLinkAncestors(packageDir);
 if(path.basename(packageDir)!==`${pkg.name}-${pkg.version}`)throw Error('固定registry包目录不一致');
 const vcs=await ordinaryBytes(path.join(packageDir,'.cargo_vcs_info.json'),64*1024);
 const vcsData=JSON.parse(vcs);
 if(hashBytes(vcs)!==item.vcsInfoSha256||vcsData.git?.sha1!==item.officialCommit||vcsData.path_in_vcs!==item.vcsPath)throw Error('固定registry VCS来源不一致');
 if(hashBytes(await ordinaryBytes(pkg.manifest_path,1024*1024))!==item.cargoTomlSha256)throw Error('固定registry Cargo声明字节变化');
 const archive=path.join(path.dirname(path.dirname(path.dirname(packageDir))),'cache',path.basename(path.dirname(packageDir)),`${pkg.name}-${pkg.version}.crate`);
 if(hashBytes(await ordinaryBytes(archive,64*1024*1024))!==item.crateSha256)throw Error('固定registry归档SHA不一致');
 const lock=await ordinaryBytes(path.join(baseDir,'worker/Cargo.lock'),4*1024*1024);
 const blocks=lock.toString('utf8').replace(/\r\n/g,'\n').split('[[package]]').filter(v=>v.includes(`name = "${pkg.name}"\n`)&&v.includes(`version = "${pkg.version}"\n`));
 if(blocks.length!==1||!blocks[0].includes(`checksum = "${item.crateSha256}"`))throw Error('固定registry锁定归档SHA不一致');
 const licensePath=path.resolve(baseDir,item.licensePath);const relative=path.relative(baseDir,licensePath);
 if(path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep))throw Error('固定许可文件路径逃逸');
 const bytes=await ordinaryBytes(licensePath,64*1024);
 if(bytes.length!==item.licenseBytes||hashBytes(bytes)!==item.licenseSha256)throw Error('固定官方许可正文SHA变化');
 return {name:pkg.name,version:pkg.version,license:item.selectedLicense,text:bytes.toString('utf8'),source:{...item,evidenceSha256:hashBytes(dataBytes),kind:'fixed-official-repository-license-at-crate-vcs-commit'}};
}

if(process.argv[1]&&samePath(process.argv[1],fileURLToPath(import.meta.url))){
const project=path.resolve(dir,'../..');
const cliArgs=process.argv.slice(2);
if(cliArgs.length&&(cliArgs.length!==2||cliArgs[0]!=='--output-dir'))throw Error('仅支持--output-dir隔离资源目录');
const output=cliArgs.length?path.resolve(cliArgs[1]):path.join(project,'src-tauri/resources/vector');
if(cliArgs.length){
 const allowed=path.join(project,'work/agent-runs');
 const relative=path.relative(allowed,output);
 if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('隔离许可目录必须在本项目work/agent-runs内');
 try{await fs.lstat(output);throw Error('隔离许可目录已存在，保留原内容');}catch(error){if(error.code!=='ENOENT')throw error;}
 let ancestor=path.dirname(output);
 if(!(await fs.stat(ancestor)).isDirectory())throw Error('隔离许可父目录必须已经存在');
 for(;;){if((await fs.lstat(ancestor)).isSymbolicLink())throw Error('隔离许可路径不允许链接或junction');const parent=path.dirname(ancestor);if(parent===ancestor)break;ancestor=parent;}
}
const manifest=path.join(dir,'worker/Cargo.toml');
const data=JSON.parse(execFileSync('cargo',['metadata','--manifest-path',manifest,'--locked','--offline','--format-version','1','--filter-platform','x86_64-pc-windows-msvc'],{windowsHide:true,maxBuffer:10*1024*1024,encoding:'utf8'}));
const active=new Set(data.resolve.nodes.map(n=>n.id));
const packages=[];const firstPartyComponents=[];const notices=[];let verifiedPatchDir;
async function sourceFiles(directory,prefix=''){
 const files=[];
 for(const entry of await fs.readdir(directory,{withFileTypes:true})){
  const name=prefix+entry.name;
  if(entry.isSymbolicLink())throw Error(`kurbo本地源码不允许链接：${name}`);
  if(entry.isDirectory())files.push(...await sourceFiles(path.join(directory,entry.name),name+'/'));
  else if(entry.isFile()&&name!=='MOMO_SOURCE.json')files.push(name);
  else if(!entry.isFile())throw Error(`kurbo本地源码含非普通文件：${name}`);
 }
 return files;
}
for(const pkg of data.packages.filter(p=>active.has(p.id)&&p.name!=='momo-vector-worker').sort((a,b)=>a.name.localeCompare(b.name)||a.version.localeCompare(b.version))){
 const firstParty=await inspectFirstParty(pkg);
 if(firstParty){firstPartyComponents.push(firstParty);continue;}
 const packageDir=path.dirname(pkg.manifest_path);const names=(await fs.readdir(packageDir,{withFileTypes:true})).filter(e=>e.isFile()&&/^(licen[cs]e|copying|notice)([-_.].*)?$/i.test(e.name)).map(e=>e.name);
 if(!names.length&&pkg.name.startsWith('inkvec-')&&pkg.source?.startsWith('git+https://github.com/logolabs/inkvec?rev=063398552190e9e8a1077338d6cbc4e902c387ed#')){
  await fs.access(path.resolve(packageDir,'../../LICENSE'));names.push('../../LICENSE');
 }
 let localPatch;
 if(pkg.name==='kurbo'&&pkg.source===null){
  const expectedDir=await fs.realpath(path.join(dir,'worker/vendor/kurbo'));
  if(await fs.realpath(packageDir)!==expectedDir)throw Error('kurbo元数据目录与固定本地补丁目录不一致');
  if((await fs.lstat(path.join(packageDir,'MOMO_SOURCE.json'))).isSymbolicLink())throw Error('kurbo来源清单不允许链接');
  const proofBytes=await fs.readFile(path.join(packageDir,'MOMO_SOURCE.json'));
  const proof=JSON.parse(proofBytes);
  if(proof.schemaVersion!==1||proof.name!=='kurbo'||proof.version!==pkg.version||proof.crateSource!=='https://static.crates.io/crates/kurbo/kurbo-0.13.1.crate'||proof.crateSha256!=='4b60dfc32f652b926df6192e55525b16d186c69d47876c3ead4da5cc9f8450e2'||proof.license!=='Apache-2.0 OR MIT')throw Error('kurbo本地补丁来源证明不一致');
  if(!proof.filesSha256||typeof proof.filesSha256!=='object'||Array.isArray(proof.filesSha256))throw Error('kurbo来源哈希清单不合法');
  const listed=Object.keys(proof.filesSha256).sort();
  for(const name of listed){
   if(!name||path.isAbsolute(name)||name.includes('\\')||name.split('/').some(p=>!p||p==='.'||p==='..'))throw Error(`kurbo来源清单路径越界：${name}`);
   if(typeof proof.filesSha256[name]!=='string'||!/^[a-f0-9]{64}$/.test(proof.filesSha256[name]))throw Error(`kurbo来源哈希不合法：${name}`);
  }
  const actual=(await sourceFiles(packageDir)).sort();
  const required=['Cargo.toml','src/lib.rs','src/cubicbez.rs','src/common.rs','src/momo_arclen_budget.rs','LICENSE-APACHE','LICENSE-MIT','MOMO_PATCH.md'];
  if(!listed.length||required.some(name=>!listed.includes(name))||JSON.stringify(listed)!==JSON.stringify(actual))throw Error('kurbo来源哈希清单与实际源码文件集合不一致');
  for(const[name,expected]of Object.entries(proof.filesSha256)){
   if(createHash('sha256').update(await fs.readFile(path.join(packageDir,name))).digest('hex')!==expected)throw Error(`kurbo本地补丁文件已变化：${name}`);
  }
  verifiedPatchDir=packageDir;
  localPatch={source:proof.crateSource,crateSha256:proof.crateSha256,modifiedUpstreamFiles:proof.modifiedUpstreamFiles,newSourceFiles:proof.newSourceFiles,sourceManifestSha256:createHash('sha256').update(proofBytes).digest('hex')};
  notices.push(`\nkurbo MOMO本地补丁（显式工作预算与scope内数值拒绝；正常运算保持）\n${await fs.readFile(path.join(packageDir,'MOMO_PATCH.md'),'utf8')}\n`);
 }
 // flo0.3.1历史crate未附LICENSE；随包提供其声明的标准Apache全文，并明确文本来源。
 let officialSupplement;
 if(!names.length){
  const fixed=await fixedOfficialLicense(pkg);
  if(fixed){officialSupplement=fixed.source;notices.push(`\n${'='.repeat(72)}\n${pkg.name} ${pkg.version} | ${pkg.license}\n固定官方仓库commit许可补充（${fixed.license}）；crate未附正文，来源与SHA见依赖清单。\n${'='.repeat(72)}\n${fixed.text}`);}
 }
 let declaredStandardLicense;
 if(!names.length&&pkg.name==='flo_curves'&&pkg.version==='0.3.1'){
  const licenseDir=path.join(dir,'worker/licenses/flo_curves');
  const sourceBytes=await fs.readFile(path.join(licenseDir,'SOURCES.json'));
  const source=JSON.parse(sourceBytes);
  const expected={
   'LICENSE-APACHE-2.0.txt':'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
   'upstream-Cargo.toml':'0181b64f1d403f9436baa74dd23e3baa8eedf36ed2263080390e703e756bb1ad',
   'upstream-cargo-vcs-info.json':'29e6954d3ff02366325c8ffa46ba79f5aafec356dee6079667cae43b501c8f32',
  };
  if(pkg.license!=='Apache-2.0'||pkg.source!=='registry+https://github.com/rust-lang/crates.io-index'
    ||source.schemaVersion!==1||source.name!=='flo_curves'||source.version!=='0.3.1'
    ||source.declaredLicense!=='Apache-2.0'||source.officialCommit!=='fccd933942532562557be2a61a706ebc0a1f1888'
    ||source.crateSHA256!=='1c227ffb4f98baa9073c033e23243089d0ed3dd1f5cd620894452074db48a29b'
    ||source.crateSource!=='https://static.crates.io/crates/flo_curves/flo_curves-0.3.1.crate'
    ||source.textBytesSource?.sha256!==expected['LICENSE-APACHE-2.0.txt'])throw Error('flo_curves声明许可来源记录不一致');
  for(const[name,hash]of Object.entries(expected)){
   if(source.filesSHA256?.[name]!==hash||createHash('sha256').update(await fs.readFile(path.join(licenseDir,name))).digest('hex')!==hash)throw Error(`flo_curves声明许可证据变化：${name}`);
  }
  declaredStandardLicense={license:'Apache-2.0',textSHA256:expected['LICENSE-APACHE-2.0.txt'],evidenceSHA256:createHash('sha256').update(sourceBytes).digest('hex'),kind:source.licenseTextKind,textBytesSource:source.textBytesSource};
  notices.push(`\n${'='.repeat(72)}\nflo_curves0.3.1 | Apache-2.0\nhttps://github.com/Logicalshift/flo_curves\n历史crate未附LICENSE；以下为其Cargo声明的标准Apache-2.0全文，复用已核验kurbo0.13.1标准许可文本，不冒称flo原始许可文件。\n${'='.repeat(72)}\n${await fs.readFile(path.join(licenseDir,'LICENSE-APACHE-2.0.txt'),'utf8')}`);
 }
 packages.push({name:pkg.name,version:pkg.version,license:pkg.license,source:pkg.source,repository:pkg.repository,licenseFiles:names,noticeStatus:names.length?'included':officialSupplement?'included-fixed-official-license':declaredStandardLicense?'included-declared-standard-license':'manifest-declared-only',...(officialSupplement?{officialSupplement}:{}),...(localPatch?{localPatch}:{}),...(declaredStandardLicense?{declaredStandardLicense}:{})});
 for(const name of names){const text=await fs.readFile(path.join(packageDir,name),'utf8');notices.push(`
${'='.repeat(72)}
${pkg.name} ${pkg.version} | ${pkg.license??'许可证未声明'} | ${name}
${pkg.repository??pkg.source??''}
${'='.repeat(72)}
${text}`);}
}
if(packages.some(p=>!p.license))throw Error('存在未声明许可的运行依赖，需要核查，未生成完成标记');
if(!verifiedPatchDir)throw Error('未找到已验证的kurbo本地补丁，未生成完成标记');
// 独立Rust等值线实现参考固定ContourPy算法说明；没有运行时Python依赖。
const contourDir=path.join(dir,'worker/licenses/contourpy');
const contourLicense=await fs.readFile(path.join(contourDir,'LICENSE.txt'));
if(createHash('sha256').update(contourLicense).digest('hex')!=='34170979fc64f4f5e6dfa66ef27dec314ffffc5852000c60f4836ec1dfbf156e')throw Error('ContourPy算法参考许可字节已变化');
const contourSource=JSON.parse(await fs.readFile(path.join(contourDir,'SOURCES.json'),'utf8'));
if(contourSource.officialTag!=='v1.3.3'||contourSource.officialCommit!==null||contourSource.files?.['base_impl-v1.3.3.h']?.sha256!=='6400c19fe068926a4a7c2c7b925bc057c38877fa6b1991d34fd8ce2bd5af74fb'||contourSource.files?.['LICENSE-contourpy.txt']?.sha256!=='34170979fc64f4f5e6dfa66ef27dec314ffffc5852000c60f4836ec1dfbf156e')throw Error('ContourPy算法参考来源记录已变化');
const algorithmReferences=[{name:'ContourPy',version:'1.3.3',license:'BSD-3-Clause',kind:'algorithm-reference-only',runtimeDependency:false,source:contourSource}];
notices.push(`\n${'='.repeat(72)}\nContourPy v1.3.3 算法参考（独立Rust实现；无Python运行时依赖）\nhttps://github.com/contourpy/contourpy/tree/v1.3.3\n${'='.repeat(72)}\n${contourLicense.toString('utf8')}`);
const ridgeSourceBytes=await fs.readFile(path.join(dir,'worker/licenses/NATIVE-RIDGE-SOURCES.json'));
if(createHash('sha256').update(ridgeSourceBytes).digest('hex')!=='d524b193d2fc44f7d2429fbf5ebd0e0edff425080d9d62ba7b9c4aebde1dd5e4')throw Error('原生ridge来源清单字节已变化');
const ridgeSource=JSON.parse(ridgeSourceBytes);
for(const reference of ridgeSource.references){
 const bytes=await fs.readFile(path.join(dir,'worker/licenses',reference.name));
 if(bytes.length!==reference.bytes||createHash('sha256').update(bytes).digest('hex')!==reference.sha256)throw Error('原生ridge版权正文已变化');
 notices.push(`\n${'='.repeat(72)}\n${reference.origin} | ${reference.license}\n${'='.repeat(72)}\n${bytes.toString('utf8')}`);
}
algorithmReferences.push({name:'Native ridge',kind:'ported-implementation-and-fixed-kernels',runtimeDependency:false,source:ridgeSource});
await fs.mkdir(output,{recursive:!cliArgs.length});
await fs.copyFile(path.join(verifiedPatchDir,'MOMO_SOURCE.json'),path.join(output,'KURBO-MOMO-SOURCE.json'));
await fs.copyFile(path.join(verifiedPatchDir,'MOMO_PATCH.md'),path.join(output,'KURBO-MOMO-PATCH.md'));
await fs.writeFile(path.join(output,'WORKER-DEPENDENCIES.json'),JSON.stringify({schemaVersion:1,target:'x86_64-pc-windows-msvc',method:'Cargo.lock + cargo metadata --locked --offline，源码包许可文件随附；不冒充逐行审计第三方代码',packages,firstPartyComponents,algorithmReferences},null,2));
await fs.writeFile(path.join(output,'WORKER-THIRD-PARTY-NOTICES.txt'),notices.join('\n'));
console.log(`已记录${packages.length}个固定第三方依赖、${firstPartyComponents.length}个本地私有组件；${packages.filter(p=>p.noticeStatus==='manifest-declared-only').length}个仅有Cargo许可声明需单独核查`);

}
