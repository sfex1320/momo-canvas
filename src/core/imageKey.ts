/** 有界缓存图片编码摘要，拖动时只比较短键，不重复扫描数 MB 的源图。 */
const cache=new Map<string,string>();
let characters=0;
export function imageFingerprint(value:string|undefined):string|undefined {
  if(value===undefined)return undefined;
  if(value.length<256)return value;
  const hit=cache.get(value);if(hit)return hit;
  let a=0x811c9dc5,b=0x9e3779b9;
  for(let i=0;i<value.length;i++){const c=value.charCodeAt(i);a=Math.imul(a^c,0x01000193);b=Math.imul(b^c,0x85ebca6b);}
  const key=`${value.length}:${a>>>0}:${b>>>0}`;
  if(value.length<=32_000_000){while(cache.size>=32||characters+value.length>32_000_000){const first=cache.keys().next().value;if(first===undefined)break;characters-=first.length;cache.delete(first);}cache.set(value,key);characters+=value.length;}
  return key;
}

/** 指纹只保留长 dataURL 的摘要；数组和普通对象独立拷贝，不改变原始素材。 */
export function keyedForFingerprint(value:unknown):unknown {
  if(typeof value==='string')return value.startsWith('data:')&&value.length>=256?'imgkey:'+imageFingerprint(value):value;
  if(Array.isArray(value))return value.map(keyedForFingerprint);
  if(value&&typeof value==='object'){
    const proto=Object.getPrototypeOf(value);
    if(proto===Object.prototype||proto===null)return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,keyedForFingerprint(v)]));
  }
  return value;
}
