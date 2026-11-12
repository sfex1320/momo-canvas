/** 模型 SVG 只保留静态绘图；不依赖 DOM，也不执行或下载其中的内容。 */
const elements = new Set(('svg g defs symbol use path rect circle ellipse line polyline polygon text tspan textPath title desc style linearGradient radialGradient stop clipPath mask pattern marker image filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence').toLowerCase().split(' '));
const entities:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",colon:':',tab:'\t',newline:'\n'};
const decoded=(value:string)=>value.replace(/&#(x[0-9a-f]+|\d+);?|&([a-z]+);/gi,(_,code:string,name:string)=>{
  if(name)return entities[name.toLowerCase()]??'';
  const n=code[0].toLowerCase()==='x'?parseInt(code.slice(1),16):Number(code);
  return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';
});
const escape=(value:string)=>value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
const localUrl=(value:string)=>/^#[\w:.-]+$/.test(value);
function safeValue(name:string,value:string) {
  const plain=decoded(value),compact=plain.replace(/[\s\u0000-\u001f\u007f]/g,'');
  // CSS 可用反斜杠把 url/http 等关键字转义；绘图属性不接受这种间接写法。
  if(plain.includes('\\'))return false;
  if(name==='href'||name==='xlink:href')return localUrl(compact)||/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(compact);
  if(/(?:javascript|vbscript|file|https?):|@import|expression\s*\(|-moz-binding|behavior\s*:/i.test(compact))return false;
  // fill/filter/clip-path/style 等位置也能引入外部资源，只放行内部片段。
  for(const match of plain.matchAll(/url\s*\(\s*(['"]?)(.*?)\1\s*\)/gi))if(!localUrl(match[2].trim()))return false;
  if(/url/i.test(plain)&&!/^.*url\s*\(/i.test(plain))return false;
  if(name==='style'&&/[\\@<>]/.test(plain))return false;
  return true;
}
export function sanitizeSvg(svg:string):string {
  // DTD、实体、样式表和可执行子树均不进入绘图结果。
  const clean=svg.replace(/<!DOCTYPE(?:[^[]*?\[[\s\S]*?\]\s*>|[^>]*>)/gi,'').replace(/<(?:[\w.-]+:)?(script|foreignObject|iframe|object|embed|audio|video|animate|animateMotion|animateTransform|set)\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?\1\s*>/gi,'').replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi,(_,css:string)=>safeValue('style',css)?`<style>${css}</style>`:'');
  return clean.replace(/<!--[^]*?-->|<\?[^]*?\?>|<![^]*?>|<(?:[^>"']|"[^"]*"|'[^']*')*>/g,tag=>{
    const match=tag.match(/^<(\/?)\s*([\w:.-]+)/);if(!match)return '';
    const name=match[2],lower=name.toLowerCase();if(!elements.has(lower))return '';
    if(match[1])return `</${name}>`;
    const attributes:string[]=[];
    const body=tag.slice(match[0].length).replace(/\/?\s*>$/,'');
    for(const attr of body.matchAll(/([^\s=/'"<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)){
      const key=attr[1],value=attr[2]??attr[3],keyLower=key.toLowerCase();
      if(/^on/i.test(key)||keyLower==='xml:base'||keyLower==='src'||keyLower==='srcset')continue;
      if(keyLower==='xmlns'||keyLower==='xmlns:xlink'){
        if(value===(keyLower==='xmlns'?'http://www.w3.org/2000/svg':'http://www.w3.org/1999/xlink'))attributes.push(`${key}="${value}"`);
      }else if(safeValue(keyLower,value))attributes.push(`${key}="${escape(decoded(value))}"`);
    }
    return `<${name}${attributes.length?' '+attributes.join(' '):''}${/\/\s*>$/.test(tag)?'/':''}>`;
  }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim().replace(/<svg\b([^>]*)>/i,(tag:string,attrs:string)=>/\sxmlns\s*=/.test(attrs)?tag:`<svg xmlns="http://www.w3.org/2000/svg"${attrs}>`);
}
