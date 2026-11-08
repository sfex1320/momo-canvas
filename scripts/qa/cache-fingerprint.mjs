/** 分项只保存摘要、路径和键；环境值始终是哈希。 */
import {createHash} from 'node:crypto';
const digest=value=>createHash('sha256').update(JSON.stringify(value)??'undefined').digest('hex');
const fixtureParts=new WeakMap();
export function fingerprintParts(data){
 const parts={},add=(key,value,entries)=>{parts[key]={hash:digest(value),...(entries?{entries}:{}),...(key.startsWith('fixtures:')?{root:key.slice(9)}:{})};};
 for(const key of ['files','directories'])add(key,data[key],Object.fromEntries(data[key]));
 if(!fixtureParts.has(data.fixtures)){
  const roots={};for(const root of data.fixtures.roots){const rows=data.fixtures.files.filter(f=>f.path===root||f.path.startsWith(root+'/'));roots['fixtures:'+root]={hash:digest({missing:data.fixtures.missing.includes(root),rows}),root,entries:Object.fromEntries(rows.map(r=>[(r.metadata?'metadata:':r.directory?'directory:':'')+r.path,r.sha256??[r.size,r.mtimeMs,r.link]]))};}fixtureParts.set(data.fixtures,roots);
 }
 Object.assign(parts,fixtureParts.get(data.fixtures));
 for(const [key,value]of Object.entries(data.environment))add('environment:'+key,value);
 add('fixturePolicy',{roots:data.fixtures.roots,excluded:data.fixtures.excluded,missing:data.fixtures.missing,mode:data.fixtures.mode});
 add('shard',data.execution?.shard);
 for(const [key,value]of Object.entries(data))if(!['files','directories','fixtures','environment'].includes(key))add(key,value);
 return parts;
}
/** 大清单按分项摘要去重，避免每次保存都重复序列化整个 docs/qa。 */
export function packFingerprintParts(parts,evidence){return Object.fromEntries(Object.entries(parts).map(([key,{entries,...part}])=>{if(entries)evidence[part.hash]??=entries;return [key,{...part,...(entries?{entriesRef:part.hash}:{})}];}));}
export function expandFingerprintParts(parts,evidence){return parts&&Object.fromEntries(Object.entries(parts).map(([key,part])=>[key,{...part,...(part.entriesRef?{entries:evidence[part.entriesRef]}:{})}]));}
export function explainFingerprint(before,after){
 if(!before)return [{component:'legacy',reason:'旧记录没有分项指纹；本次重跑后可逐项解释'}];
 return [...new Set([...Object.keys(before),...Object.keys(after)])].sort().filter(key=>before[key]?.hash!==after[key]?.hash).map(component=>{
  const a=before[component]?.entries,b=after[component]?.entries;
  const files=a||b?[...new Set([...Object.keys(a??{}),...Object.keys(b??{})])].sort().filter(key=>JSON.stringify(a?.[key])!==JSON.stringify(b?.[key])).map(path=>({path,change:!(path in (a??{}))?'added':!(path in (b??{}))?'removed':'changed'})):undefined;
  return {component,reason:component.startsWith('fixtures:')?'夹具根 '+component.slice(9)+' 的输入清单或内容变了':'指纹分项变化',...(files?{files}:{})};
 });
}
