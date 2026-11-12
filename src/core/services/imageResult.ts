import {sanitizeSvg} from '../sanitizeSvg';

const formats:Record<string,string>={png:'image/png',jpeg:'image/jpeg',jpg:'image/jpeg',webp:'image/webp',gif:'image/gif',svg:'image/svg+xml',bmp:'image/bmp'};
const svgText=(value:string)=>/^\s*(?:\uFEFF)?\s*(?:<\?xml\b[\s\S]*?\?>\s*)?(?:(?:<!--[^]*?-->|<!DOCTYPE(?:[^[]*?\[[\s\S]*?\]\s*>|[^>]*>))\s*)*<svg\b/i.test(value);
function decodeBase64(value:string):Uint8Array|undefined {
  try{const binary=atob(value.replace(/\s/g,'')),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return bytes;}catch{return;}
}
export function sniffImageBytes(bytes:Uint8Array):string|undefined {
  if(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)return 'image/png';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  const prefix=new TextDecoder().decode(bytes.subarray(0,4096));
  if(/^GIF8[79]a/.test(prefix))return 'image/gif';
  if(/^RIFF[\s\S]{4}WEBP/.test(prefix))return 'image/webp';
  if(/^BM/.test(prefix))return 'image/bmp';
  if(svgText(prefix))return 'image/svg+xml';
}
function imageBytes(value:string):Uint8Array|undefined {
  if(/^data:/i.test(value)){
    const comma=value.indexOf(',');if(comma<0)return;
    return /;base64\s*$/i.test(value.slice(0,comma))?decodeBase64(value.slice(comma+1)):new TextEncoder().encode(decodeURIComponent(value.slice(comma+1)));
  }
  if(svgText(value))return new TextEncoder().encode(value);
  return decodeBase64(value);
}
/** 按文件头识别，不能依赖服务商声明或 dataURL 的 MIME。 */
export function sniffImageMime(value:string):string|undefined {
  const s=value.trim();if(svgText(s))return 'image/svg+xml';
  const encoded=(text:string)=>{const bytes=decodeBase64(text.slice(0,64)),quick=bytes?sniffImageBytes(bytes):undefined;return quick??(text.length>64?sniffImageBytes(decodeBase64(text.slice(0,5464))??new Uint8Array()):undefined);};
  if(!/^data:/i.test(s)){
    const b64=s.replace(/\s/g,'');if(!/^[a-z0-9+/]+={0,2}$/i.test(b64)||b64.length<8)return;
    return encoded(b64);
  }
  try{
    const comma=s.indexOf(',');if(/;base64\s*$/i.test(s.slice(0,comma)))return encoded(s.slice(comma+1,comma+1+5464));
    const bytes=imageBytes(s);return bytes?sniffImageBytes(bytes):undefined;
  }catch{return;}
}
const encodeBase64=(bytes:Uint8Array)=>{let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);};
export function isSvgImageResult(value:string):boolean {const mime=sniffImageMime(value);return mime?mime==='image/svg+xml':/^data:image\/svg\+xml[;,]/i.test(value);}

/** 裸编码先识别再解析 URL；响应格式只在文件头无法辨认时作后备。 */
export function normalizeImageResult(value:string,baseUrl:string,outputFormat?:string,onNotice?:(notice:string)=>void):string {
  const s=value.trim();if(/^(https?:|blob:)/i.test(s))return s;
  const detected=sniffImageMime(s),declared=outputFormat?formats[outputFormat.toLowerCase()]:undefined;
  const prefixMime=s.match(/^data:([^;,]+)/i)?.[1]?.toLowerCase();
  if(detected&&((declared&&detected!==declared)||(prefixMime&&detected!==prefixMime)))onNotice?.(`响应声明格式为 ${declared??prefixMime}，文件内容为 ${detected}，已按文件内容保存。`);
  const mime=detected??prefixMime??declared;
  if(mime&&(/^(?:data:|\s*<)/i.test(s)||/^[a-z0-9+/\s]+={0,2}$/i.test(s))){
    if(mime==='image/svg+xml'){
      const bytes=imageBytes(s);if(!bytes)throw Error('无法读取 SVG 矢量结果');
      const safe=sanitizeSvg(new TextDecoder().decode(bytes));if(!svgText(safe))throw Error('SVG 矢量结果缺少有效图形');
      return `data:image/svg+xml;base64,${encodeBase64(new TextEncoder().encode(safe))}`;
    }
    if(/^data:/i.test(s)&&(!detected||prefixMime===detected))return s;
    const payload=/^data:/i.test(s)?s.slice(s.indexOf(',')+1):s.replace(/\s/g,'');
    return `data:${mime};base64,${payload}`;
  }
  if(s.startsWith('//'))return `https:${s}`;
  if(!baseUrl)return s;
  return new URL(s,`${baseUrl.replace(/\/+$/,'')}/`).toString();
}

/** GIF 为逻辑屏幕（首帧）大小；SVG 只采用明确的固有尺寸，避免浏览器 300×150 默认值。 */
export function imageResultDimensions(value:string):{w:number;h:number}|null {
  const mime=sniffImageMime(value);if(mime!=='image/gif'&&mime!=='image/svg+xml')return null;
  const bytes=mime==='image/gif'?imageBytes(/^data:/i.test(value)?value.slice(0,value.indexOf(',')+1)+value.slice(value.indexOf(',')+1,value.indexOf(',')+1+64):value.slice(0,64)):imageBytes(value);if(!bytes)return null;
  if(mime==='image/gif'){const w=bytes[6]|bytes[7]<<8,h=bytes[8]|bytes[9]<<8;return w>0&&h>0?{w,h}:null;}
  const text=new TextDecoder().decode(bytes),root=text.match(/<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i)?.[0];if(!root)return null;
  const attr=(name:string)=>root.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`,'i'))?.[1];
  const length=(s:string|undefined)=>{const m=s?.trim().match(/^((?:\d+(?:\.\d*)?|\.\d+))(px|pt|pc|in|cm|mm)?$/i);if(!m)return 0;const factors:Record<string,number>={px:1,pt:96/72,pc:16,in:96,cm:96/2.54,mm:96/25.4};const n=Number(m[1])*(factors[m[2]?.toLowerCase()??'px']??1);return Number.isFinite(n)&&n>0?n:0;};
  let w=length(attr('width')),h=length(attr('height'));
  const view=attr('viewBox')?.trim().split(/[\s,]+/).map(Number);if(view?.length===4&&view.every(Number.isFinite)&&view[2]>0&&view[3]>0){if(!w&&!h){w=view[2];h=view[3];}else if(!w)w=h*view[2]/view[3];else if(!h)h=w*view[3]/view[2];}
  return Number.isFinite(w)&&Number.isFinite(h)&&w>0&&h>0?{w,h}:null;
}
