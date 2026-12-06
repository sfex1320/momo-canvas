/** 内容指纹的纯实现，修订记录不必加载参考正文存储。 */
export function skillFingerprint(text:string):string {
  let h=0x811c9dc5;
  for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0;}
  return h.toString(16).padStart(8,'0')+'_'+text.length.toString(36);
}
