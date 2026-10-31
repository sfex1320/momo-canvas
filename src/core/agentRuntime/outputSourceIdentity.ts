import type { AgentAssetReplacementMedia, AgentAssetReplacementSlot, AgentOutputSourceIdentity, AgentRuntimeRun, AgentRuntimeTask, AppNode, AssetItem } from '../types';
import { fetchBytes } from '../services/assetFiles';
import { hydrateBoards } from '../blobStore';

const PREFIX = 'momo-output-source:v1:';
const MAX_BYTES = 128 * 1024 * 1024;
// 按键和值的字符数计量：256Mi字符可容纳单个128MiB媒体的Base64；另限256键。
// 仅淘汰可重新fresh核验的内存别名，不动blob、节点、资产或事务；同步缓存未命中必须拒绝。
const MAX_ALIAS_KEYS = 256, MAX_ALIAS_CHARACTERS = 256 * 1024 * 1024;
const aliases = new Map<string, string>();
let aliasCharacters = 0;
function cachedAlias(key: string): string | undefined {
  const value = aliases.get(key);
  if (value !== undefined) { aliases.delete(key); aliases.set(key, value); }
  return value;
}
function cacheAlias(key: string, value: string): void {
  const characters = key.length + value.length;
  if (characters > MAX_ALIAS_CHARACTERS) throw Error('输出exact literal超过有界缓存上限');
  const previous = aliases.get(key);
  if (previous !== undefined) { aliasCharacters -= key.length + previous.length; aliases.delete(key); }
  while (aliases.size >= MAX_ALIAS_KEYS || aliasCharacters + characters > MAX_ALIAS_CHARACTERS) {
    const oldest = aliases.entries().next().value;
    if (!oldest) throw Error('输出别名缓存预算状态无效');
    aliases.delete(oldest[0]); aliasCharacters -= oldest[0].length + oldest[1].length;
  }
  aliases.set(key, value); aliasCharacters += characters;
}
/** 只读预算统计，不返回媒体literal或token。 */
export function agentOutputSourceCacheUsage(): { keys: number; characters: number; maxKeys: number; maxCharacters: number } {
  return { keys: aliases.size, characters: aliasCharacters, maxKeys: MAX_ALIAS_KEYS, maxCharacters: MAX_ALIAS_CHARACTERS };
}
const sha = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), n => n.toString(16).padStart(2, '0')).join('');
const textSha = (value: string) => sha(new TextEncoder().encode(value));
const inline = (value: string) => /^(data:|momoblob:)/i.test(value);
const canonical = (value: unknown): string => JSON.stringify(value, (_k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b))) : v);
async function literal(value: string): Promise<string> {
  const result = value.startsWith('momoblob:') ? await hydrateBoards(value) : value;
  if (typeof result !== 'string' || result.startsWith('momoblob:')) throw Error('原外置输出无法读取');
  return result;
}
async function token(value: string): Promise<string> {
  const raw = await literal(value), result = PREFIX + await textSha(raw) + ':' + raw.length;
  cacheAlias(value, result); cacheAlias(raw, result);
  return result;
}
/** 不使用momoblob前缀：账本重载不会把紧凑证明自动展开成大Base64。 */
export async function compactAgentOutputShape<T>(value: T): Promise<T> {
  const walk = async (v: unknown): Promise<unknown> => {
    if (typeof v === 'string') return inline(v) ? token(v) : v;
    if (Array.isArray(v)) return Promise.all(v.map(walk));
    if (v && typeof v === 'object') return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await walk(x)])));
    return v;
  };
  return await walk(value) as T;
}
/** 只匹配本次异步SHA已绑定的exact literal；未知新字符串不能沿旧缓存通过CAS。 */
export function compactAgentOutputShapeSync<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string' && inline(v)) { const hit = cachedAlias(v); if (!hit) throw Error('输出exact literal尚未校验或已变化'); return hit; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}
/** 仅从当前原节点取回已SHA核定的raw；不会重编码图片或改写整节点躲避CAS。 */
export function materializeAgentOutputShape<T>(value: T, current: unknown): T {
  const walk = (v: unknown, actual: unknown): unknown => {
    if (typeof v === 'string' && v.startsWith(PREFIX)) {
      if (typeof actual !== 'string' || !inline(actual) || cachedAlias(actual) !== v) throw Error('当前原槽缺少已核验exact literal');
      return actual;
    }
    if (Array.isArray(v)) return v.map((item, index) => walk(item, Array.isArray(actual) ? actual[index] : undefined));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, actual && typeof actual === 'object' ? (actual as Record<string,unknown>)[k] : undefined)]));
    return v;
  };
  return walk(value, current) as T;
}

export function agentOutputSourceCompletion(run: AgentRuntimeRun, task: AgentRuntimeTask, asset: AgentAssetReplacementMedia): AgentOutputSourceIdentity['completion'] {
  if (asset.agentRun?.runId === run.id && asset.agentRun.taskId === task.id) {
  if (asset.boardId !== run.boardId || asset.nodeId !== task.nodeId) throw Error('原输出画布或节点归属变化');
    const attempt = task.attempts.find(a => a.id === asset.agentRun!.attemptId && a.status === 'done' && a.assetIds?.includes(asset.id));
    if (!attempt || attempt.signature !== task.inputSignature) throw Error('原输出缺同run/task的已完成attempt归属');
    return { kind: 'attempt', id: attempt.id };
  }
  const seen = new Set<string>();
  for (let record = run.assetReplacement; record; record = record.previous) {
    if (seen.has(record.id) || seen.size >= 32) throw Error('原输出采用历史无效'); seen.add(record.id);
    if (record.schemaVersion===1 && record.runId===run.id && record.boardId===run.boardId && record.taskId===task.id && record.targetNodeId===task.nodeId && record.phase==='committed' && record.outputKind===asset.kind && canonical(record.newAsset)===canonical(asset)) return { kind: 'asset-replacement', id: record.id };
  }
  throw Error('原输出缺本任务生成或明确采用归属');
}
export function agentSelectedOutputSource(task: AgentRuntimeTask, node: AppNode, kind: 'image'|'video'): Array<{src:string;slot:AgentAssetReplacementSlot;sourceIndex?:number}> {
  const d = node.data as Record<string, unknown>;
  if (kind === 'image' && ['imageGen', 'comfy'].includes(task.kind)) {
    const picked = Number.isSafeInteger(d.picked) ? Number(d.picked) : 0, results = Array.isArray(d.results) ? d.results : [];
    return typeof results[picked] === 'string' && !!results[picked] ? [{src:results[picked],slot:{field:'results',action:'append-pick'},sourceIndex:picked}] : [];
  }
  if (kind === 'video' && task.kind === 'videoGen') return typeof d.resultUrl === 'string' && !!d.resultUrl ? [{src:d.resultUrl,slot:{field:'resultUrl',action:'replace'}}] : [];
  if (kind === 'video' && task.kind === 'comfy') return (Array.isArray(d.videoResults)?d.videoResults:[]).flatMap((src,index)=>typeof src==='string'&&!!src?[{src,slot:{field:'videoResults' as const,action:'replace' as const,index}}]:[]);
  return [];
}
export type AgentFreshOutputSource = AgentOutputSourceIdentity & { sourceExact: string };
export async function readAgentOutputSourceIdentity(input: {
  run: AgentRuntimeRun; task: AgentRuntimeTask; node: AppNode; asset: AgentAssetReplacementMedia;
  sourceUrl:(path:string)=>string; assertCurrent?:()=>void; signal?:AbortSignal;
  expected?:{identity:AgentOutputSourceIdentity;oldSrc:string};
}): Promise<AgentFreshOutputSource> {
  const {run,task,node,asset}=input, guard=()=>{input.signal?.throwIfAborted();input.assertCurrent?.();}; guard();
  if(node.id!==task.nodeId||node.type!==task.kind||task.nodeId!==`${run.id}_${task.id}`||node.data.ignored)throw Error('原输出节点/task/run归属变化');
  const completion=agentOutputSourceCompletion(run,task,asset);
  if(!input.expected&&!task.outputAssetIds.includes(asset.id))throw Error('资产不是本任务当前输出');
  let choices=agentSelectedOutputSource(task,node,asset.kind==='image'?'image':'video');
  if(input.expected){
    const p=input.expected.identity;
    if(p.slot.field==='results') { const values=Array.isArray(node.data.results)?node.data.results:[],src=values[p.sourceIndex!]; choices=typeof src==='string'?[{src,slot:p.slot,sourceIndex:p.sourceIndex}]:[]; }
    else choices=[{src:input.expected.oldSrc,slot:p.slot}];
  }
  const assetRead=await fetchBytes(asset.path,{maxBytes:MAX_BYTES,assertCurrent:guard});guard();
  if(!assetRead.bytes.length||assetRead.bytes.length>MAX_BYTES)throw Error('原输出文件为空或超过有界上限');
  const mediaSHA256=await sha(assetRead.bytes);guard();if(mediaSHA256!==asset.sha256)throw Error('原输出图库文件SHA已变化');
  const matches:AgentFreshOutputSource[]=[];
  for(const c of choices){
    const local=c.src===asset.path||c.src===input.sourceUrl(asset.path);
    if(!local&&!inline(c.src))continue;
    if(!local&&asset.kind!=='image')continue;
    const sourceExact=await literal(c.src);guard();
    if(sourceExact.length>MAX_BYTES*2)throw Error('原输出内联媒体超过有界上限');
    const sourceRead=local?assetRead:await fetchBytes(sourceExact,{maxBytes:MAX_BYTES,assertCurrent:guard});guard();
    if(sourceRead.bytes.length!==assetRead.bytes.length||await sha(sourceRead.bytes)!==mediaSHA256){guard();continue;}guard();
    const proof:AgentFreshOutputSource={schemaVersion:1,runId:run.id,taskId:task.id,assetId:asset.id,completion,slot:c.slot,...(c.sourceIndex!==undefined?{sourceIndex:c.sourceIndex}:{}),mediaSHA256,byteLength:assetRead.bytes.length,source:{kind:local?'local':'data-url',literalSHA256:await textSha(sourceExact),literalLength:sourceExact.length},sourceExact:c.src};guard();
    matches.push(proof);
  }
  if(matches.length!==1)throw Error('当前精确输出槽与原图库媒体不唯一或bytes不一致');
  const result=matches[0];
  if(input.expected&&(canonical(agentOutputSourceProof(result))!==canonical(input.expected.identity)||await compactAgentOutputShape(result.sourceExact)!==input.expected.oldSrc))throw Error('原输出source、attempt或exact literal证明已变化');
  guard();return result;
}
export function agentOutputSourceProof(value:AgentFreshOutputSource):AgentOutputSourceIdentity {const {sourceExact:_raw,...proof}=value;return structuredClone(proof);}
export function validateAgentOutputSourceIdentity(p:AgentOutputSourceIdentity):void {
  if(!p||p.schemaVersion!==1||![p.runId,p.taskId,p.assetId,p.completion?.id].every(v=>typeof v==='string'&&v.length>0&&v.length<=256)||!['attempt','asset-replacement'].includes(p.completion.kind)||!/^[a-f0-9]{64}$/.test(p.mediaSHA256)||!Number.isSafeInteger(p.byteLength)||p.byteLength<1||p.byteLength>MAX_BYTES||!p.source||!['local','data-url'].includes(p.source.kind)||!/^[a-f0-9]{64}$/.test(p.source.literalSHA256)||!Number.isSafeInteger(p.source.literalLength)||p.source.literalLength<1||p.slot?.field==='results'&&(!Number.isSafeInteger(p.sourceIndex)||p.sourceIndex!<0))throw Error('输出身份证明无效');
}
/** 界面只用于识别当前项；执行仍走锁内fresh文件/RAW校验。 */
export async function readAgentCurrentOutputSourceIdentity(run:AgentRuntimeRun,task:AgentRuntimeTask,node:AppNode,asset:AssetItem,sourceUrl:(path:string)=>string,assertCurrent:()=>void,signal:AbortSignal):Promise<AgentFreshOutputSource>{
  signal.throwIfAborted();assertCurrent();if(asset.deletedAt||!['image','video'].includes(asset.kind))throw Error('当前资产不可用');const {bytes}=await fetchBytes(asset.path,{maxBytes:MAX_BYTES,assertCurrent});assertCurrent();
  return readAgentOutputSourceIdentity({run,task,node,asset:{id:asset.id,kind:asset.kind as 'image'|'video',path:asset.path,sha256:await sha(bytes),boardId:asset.boardId,nodeId:asset.nodeId,agentRun:asset.agentRun,director:asset.director,lineage:asset.lineage},sourceUrl,assertCurrent,signal});
}
