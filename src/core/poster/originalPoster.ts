import type { OriginalPosterRenderInput, OriginalPosterRenderResult, OriginalPosterCheck, PosterJob, PosterText, PosterFont } from '../types';
import { validateOriginalPosterSpec } from "./originalPosterSchema.ts";
export { validateOriginalPosterSpec } from "./originalPosterSchema.ts";
import { renderPosterComposite, type PosterRenderer } from './export.ts';
import { fontRenderer, fitPosterText } from './textLayout.ts';
import { containPosterMatrix, posterOutputSize } from './geometry.ts';

// 仅声明式本地像素操作；不读 store、不请求模型、不枚举或安装字体、不落盘。
const ID=/^[A-Za-z0-9_-]{1,100}$/, RESERVED_IDS=new Set(['__proto__','prototype','constructor']), SHA=/^[a-f0-9]{64}$/;
function fail(message:string):never{throw Error(message);}
function object(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail('排版字段必须是普通对象');
  return value as Record<string,unknown>;
}
function keys(value:Record<string,unknown>,allowed:string[]){if(Object.keys(value).some(k=>!allowed.includes(k)))fail('排版包含未允许字段');}

function id(value:unknown):asserts value is string{if(typeof value!=='string'||!ID.test(value)||RESERVED_IDS.has(value))fail('排版标识无效或命中原型保留键');}

function text(value:unknown,max:number,label:string):asserts value is string{if(typeof value!=='string'||!value.trim()||value.length>max||/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value))fail(`${label}为空或含控制字符`);}
function unique(values:string[],label:string){if(new Set(values).size!==values.length)fail(`${label}标识重复`);}
function stable(value:unknown):string{
  if(Array.isArray(value))return `[${value.map(stable).join(',')}]`;
  if(value&&typeof value==='object')return `{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
  return JSON.stringify(value)??'null';
}

function inside(r:{x:number;y:number;width:number;height:number},width:number,height:number,safe:number){
  return r.x>=safe&&r.y>=safe&&r.x+r.width<=width-safe&&r.y+r.height<=height-safe;
}

/** contract 必须来自调用方冻结的真实文案/资产/交付目标，不能采用模型自己改过的合同。 */


function dataUrl(bytes:Uint8Array){
  const parts:string[]=[];for(let off=0;off<bytes.length;off+=32768){let s='';for(let i=off;i<Math.min(off+32768,bytes.length);i++)s+=String.fromCharCode(bytes[i]);parts.push(s);}return `data:image/png;base64,${btoa(parts.join(''))}`;
}
function pngBytes(src:string){
  const prefix='data:image/png;base64,';if(!src.startsWith(prefix))fail('渲染未返回PNG');const s=atob(src.slice(prefix.length)),b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return b;
}
function pngSize(bytes:Uint8Array){
  if(bytes.length<33||bytes.length>32*1024*1024||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||![73,72,68,82].every((v,i)=>bytes[i+12]===v))fail('仅接受有界真实PNG源资产');
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),width=d.getUint32(16),height=d.getUint32(20);posterOutputSize({posterJob:{outputSize:{width,height}}});return {width,height};
}
async function digest(bytes:Uint8Array){const hash=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer);return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');}
function dimensions(image:CanvasImageSource){const im=image as {naturalWidth?:number;naturalHeight?:number;width?:number;height?:number};return {width:im.naturalWidth??im.width,height:im.naturalHeight??im.height};}
function context(canvas:HTMLCanvasElement){const ctx=canvas.getContext('2d');if(!ctx)fail('无法创建排版画布');return ctx;}
function luminance(r:number,g:number,b:number){const f=(v:number)=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};return .2126*f(r)+.7152*f(g)+.0722*f(b);}
function contrast(a:Uint8ClampedArray,b:Uint8ClampedArray,i:number){const x=luminance(a[i],a[i+1],a[i+2]),y=luminance(b[i],b[i+1],b[i+2]);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
function fontSnapshot(font:PosterFont):PosterFont{
  text(font.postScriptName,160,'字体标识');text(font.family,160,'字体族');text(font.label,240,'字体标签');
  if(/["\\]/u.test(font.family)||font.style!==undefined&&!['normal','italic'].includes(font.style)||font.weight!==undefined&&(!Number.isInteger(font.weight)||font.weight<1||font.weight>1000))fail('字体登记字段无效');
  return {postScriptName:font.postScriptName,family:font.family,label:font.label,weight:font.weight,style:font.style};
}

/** 返回纯像素候选；调用方负责原图库落盘、真实来源归属及原画布采用。 */
export async function renderOriginalPosterVariant(input:OriginalPosterRenderInput):Promise<OriginalPosterRenderResult>{
  const {signal,assertCurrent,loadFont}=input;
  const guard=()=>{signal.throwIfAborted();assertCurrent();};guard();
  const spec=validateOriginalPosterSpec(input.spec,input.contract),contract=structuredClone(input.contract),identity=structuredClone(input.identity);
  keys(object(identity),['boardId','nodeId','jobId']);for(const k of ['boardId','nodeId','jobId'] as const)id(identity[k]);
  const v=spec.variants.find(v=>v.id===input.variantId);if(!v)fail('未找到目标尺寸方案');
  const jobId=`${identity.jobId}_${v.id}`,nodeIds=[identity.nodeId,jobId,`${jobId}_group`,...v.elements.map(e=>`${jobId}_group_${e.id}`)];unique(nodeIds,'身份');
  if(typeof loadFont!=='function'||!Array.isArray(input.fonts)||!input.fonts.length||input.fonts.length>4096)fail('缺少真实字体登记或loadFont接口');
  const fonts=input.fonts.map(fontSnapshot);unique(fonts.map(f=>f.postScriptName),'字体');
  const baseRenderer=input.renderer??fontRenderer(fonts),ownedCanvases=new Set<HTMLCanvasElement>();
  const renderer:PosterRenderer={createCanvas:(w,h)=>{const c=baseRenderer.createCanvas(w,h);ownedCanvases.add(c);return c;},loadImage:src=>baseRenderer.loadImage(src),hasFont:name=>baseRenderer.hasFont(name)};
  const release=(c:HTMLCanvasElement)=>{c.width=c.height=1;ownedCanvases.delete(c);};
  const composite=async(candidate:PosterJob)=>{const before=new Set(ownedCanvases),c=await renderPosterComposite(candidate,renderer);for(const child of [...ownedCanvases])if(child!==c&&!before.has(child))release(child);return c;};
  const checks:OriginalPosterCheck[]=[],check=(rule:string,evidence:string,elementId?:string)=>checks.push({rule,passed:true,evidence,elementId});
  try {
  if(!Array.isArray(input.assets)||input.assets.length!==spec.sourceAssets.length)fail('输入资产数量或来源不一致');
  unique(input.assets.map(a=>{id(a.id);return a.id;}),'输入资产');
  // 在任何源副本分配前检查全部字节和PNG头边界，拒绝超限输入不能先复制整图。
  for(const a of input.assets){if(!(a.bytes instanceof Uint8Array))fail('资产bytes无效');const size=pngSize(a.bytes);if(size.width!==a.width||size.height!==a.height)fail('源资产真实尺寸与声明不符');}
  const assets=input.assets.map(a=>{if(!(a.bytes instanceof Uint8Array))fail('资产bytes无效');return {...a,bytes:new Uint8Array(a.bytes)};});
  const loaded=new Map<string,CanvasImageSource>();
  for(const a of assets){
    const expected=spec.sourceAssets.find(s=>s.id===a.id);if(!expected||a.sha256!==expected.sha256||!SHA.test(a.sha256))fail('资产SHA来源与合同不一致');
    const size=pngSize(a.bytes);if(size.width!==a.width||size.height!==a.height)fail('源资产真实尺寸与声明不符');
    const actual=await digest(a.bytes);guard();if(actual!==expected.sha256)fail('源资产实际SHA指纹不符');
    const image=await renderer.loadImage(dataUrl(a.bytes));guard();const decoded=dimensions(image);if(decoded.width!==a.width||decoded.height!==a.height)fail('源资产解码尺寸不符');
    const probe=renderer.createCanvas(a.width,a.height);context(probe).drawImage(image,0,0);const data=context(probe).getImageData(0,0,a.width,a.height).data;let visible=0;
    for(let i=3;i<data.length;i+=4){if(i%(a.width*4*64)===3)guard();if(data[i]>=32)visible++;}release(probe);
    if(!visible)fail('源资产为透明空图，没有可见像素');loaded.set(a.id,image);check('source-sha',`${a.id}:SHA256=${actual};${a.width}x${a.height};visible=${visible}`);
  }
  const bg=v.elements.find((e):e is Extract<typeof e,{type:'background'}>=>e.type==='background')!;
  const sourceCanvas=renderer.createCanvas(v.width,v.height);context(sourceCanvas).fillStyle=bg.color;context(sourceCanvas).fillRect(0,0,v.width,v.height);
  const sourceSrc=sourceCanvas.toDataURL('image/png'),sourceBytes=pngBytes(sourceSrc),sourceHash=await digest(sourceBytes);guard();release(sourceCanvas);
  const size={width:v.width,height:v.height},job:PosterJob={schemaVersion:1,id:jobId,boardId:identity.boardId,sourceNodeId:identity.nodeId,sourceHash,sourceSrc,inputRevision:0,revision:0,stage:'draft',sourceSize:size,inferenceSize:{...size},outputSize:{...size},sourceToInference:[1,0,0,1,0,0],inferenceToOutput:[1,0,0,1,0,0],layers:[],texts:[],issues:[],completedStages:{},preserveSourceAlpha:false,originalTextCleared:true};
  for(const [index,e]of v.elements.entries()){
    guard();
    if(e.type==='background'){job.layers.push({id:e.id,name:'声明式背景',role:'background',src:sourceSrc,box:[0,0,1,1],zIndex:index,visible:true,origin:'original',sourceHash,inferred:false,adopted:false});continue;}
    if(e.type==='image'){
      const a=assets.find(a=>a.id===e.assetId)!,ref=spec.sourceAssets.find(a=>a.id===e.assetId)!,m=containPosterMatrix(a,{width:e.width,height:e.height}),scaledWidth=a.width*m[0],scaledHeight=a.height*m[3],epsilon=Number.EPSILON*Math.max(e.width,e.height)*4;
      if(scaledWidth>e.width+epsilon||scaledHeight>e.height+epsilon)fail('素材contain实际尺寸越出声明槽');
      // 整数槽边界只去掉浮点ceil多出的空边，绘图仍使用同一个等比scale。
      const w=Math.min(e.width,Math.ceil(scaledWidth)),h=Math.min(e.height,Math.ceil(scaledHeight));
      if(w<2||h<2)fail('素材缩放后不足有效像素尺寸');
      const c=renderer.createCanvas(w,h);context(c).drawImage(loaded.get(a.id)!, (w-a.width*m[0])/2,(h-a.height*m[3])/2,a.width*m[0],a.height*m[3]);
      const x=e.x+Math.floor((e.width-w)/2),y=e.y+Math.floor((e.height-h)/2);
      if(x<e.x||y<e.y||x+w>e.x+e.width||y+h>e.y+e.height||!inside({x,y,width:w,height:h},v.width,v.height,v.safePx))fail('素材实际contain层越出声明槽或安全区');
      // 按冻结来源顺序编号，同一素材在不同比例中保持同名；来源校验仍使用ID和SHA。
      const roleNumber=spec.sourceAssets.filter(s=>s.role===ref.role).findIndex(s=>s.id===a.id)+1,name=(ref.role==='logo'?'Logo':'主图')+(roleNumber>1?` ${roleNumber}`:'');
      job.layers.push({id:e.id,name,role:ref.role==='logo'?'logo':'decoration',src:c.toDataURL('image/png'),box:[x/v.width,y/v.height,w/v.width,h/v.height],zIndex:index,visible:true,origin:'original',sourceHash:a.sha256,inferred:false,adopted:false});release(c);
      check('contain',`${a.id}:uniformScale=${m[0]};pixelRect=${x},${y},${w},${h};无裁切等比留边`,e.id);continue;
    }
    const copy=spec.requiredCopy.find(c=>c.id===e.copyId)!,font=fonts.find(f=>f.postScriptName===e.fontPostScriptName);if(!font||!renderer.hasFont(font.postScriptName))fail(`缺少已登记字体:${e.fontPostScriptName}`);
    await loadFont(structuredClone(font),copy.text);guard();
    let t:PosterText={id:e.id,rawText:copy.text,confirmedText:copy.text,confirmed:true,sourceBox:[e.x,e.y,e.width,e.height],sourcePolygon:[],confidence:null,fontPostScriptName:font.postScriptName,fontFamily:font.family,fontWeight:font.weight,fontStyle:font.style,fontSizePx:e.fontSizePx,lineHeightPx:e.lineHeightPx,letterSpacingPx:0,color:e.color,align:'left',rotationDeg:0,baselinePx:0,transform:[1,0,0,1,e.x,e.y],mode:'editable',fontConfirmed:true};
    t=await fitPosterText(t,job);guard();const k=t.transform[0];
    // 原贴框函数会放大，原创排版以声明字号为上限，等比缩小时仍守冻结下限。
    if(k>1)t={...t,transform:[1,0,0,1,e.x-(e.x-t.transform[4])/k,e.y]};
    if(t.transform[1]!==0||t.transform[2]!==0||t.transform[0]!==t.transform[3]||t.transform[0]<=0||t.fontSizePx*t.transform[0]+1e-6<Math.max(e.minFontSizePx,copy.minFontSizePx))fail(`文字「${e.copyId}」贴框后有效字号不足`);
    job.texts.push(t);job.layers.push({id:e.id,name:copy.text,role:'text',src:'',box:[0,0,1,1],zIndex:index,visible:true,origin:'text-render',sourceHash,inferred:false,adopted:false,textId:t.id});
    check('copy-exact',`${copy.id}:${JSON.stringify(copy.text)};effectivePx=${t.fontSizePx*t.transform[0]};font=${font.postScriptName}`,e.id);
  }
  // 字形真实像素必须在安全区中、没有被背景吞没；最终成品与无字底图直接比较。
  const canvas=await composite(job);guard();
  const background=await composite({...job,layers:job.layers.filter(l=>!l.textId)});guard();
  const final=context(canvas).getImageData(0,0,v.width,v.height).data,basePixels=context(background).getImageData(0,0,v.width,v.height).data;release(background);
  for(const layer of job.layers.filter(l=>!l.textId&&l.role!=='background')){
    if(layer.role==='logo'){
      const mask=await composite({...job,layers:[layer]});guard();
      const above=await composite({...job,layers:job.layers.filter(l=>l.visible&&l.zIndex>layer.zIndex)});guard();
      const logoPixels=context(mask).getImageData(0,0,v.width,v.height).data,coverPixels=context(above).getImageData(0,0,v.width,v.height).data;let pixels=0,occluded=0;
      for(let y=0;y<v.height;y++){if(y%64===0)guard();for(let x=0;x<v.width;x++){const p=(y*v.width+x)*4+3;if(!logoPixels[p])continue;pixels++;if(coverPixels[p])occluded++;}}
      release(mask);release(above);if(!pixels||occluded)fail(`Logo「${layer.id}」真实非透明像素被后续图层遮盖:${occluded}/${pixels}`);
      check('logo-unoccluded',`nontransparentPixels=${pixels};occludedPixels=0;按实际alpha检查，透明留白允许其他内容`,layer.id);
    }
    const without=await composite({...job,layers:job.layers.filter(l=>l.id!==layer.id)});guard();
    const underlying=context(without).getImageData(0,0,v.width,v.height).data;let changed=0;
    for(let y=0;y<v.height;y++){if(y%64===0)guard();for(let x=0;x<v.width;x++){const p=(y*v.width+x)*4;if(Math.max(Math.abs(final[p]-underlying[p]),Math.abs(final[p+1]-underlying[p+1]),Math.abs(final[p+2]-underlying[p+2]),Math.abs(final[p+3]-underlying[p+3]))>=8)changed++;}}
    release(without);if(!changed)fail(`素材「${layer.id}」最终没有有效可见像素`);check('image-visible',`finalChangedPixels=${changed}`,layer.id);
  }
  for(const layer of job.layers.filter(l=>l.textId)){
    const mask=await composite({...job,layers:[layer]});guard();const ink=context(mask).getImageData(0,0,v.width,v.height).data;
    let inkPixels=0,visiblePixels=0,minX=v.width,minY=v.height,maxX=-1,maxY=-1;
    for(let y=0;y<v.height;y++){if(y%64===0)guard();for(let x=0;x<v.width;x++){const p=(y*v.width+x)*4;if(ink[p+3]<32)continue;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
      if(ink[p+3]>=192){inkPixels++;if(final[p+3]>=192&&contrast(final,basePixels,p)>=3)visiblePixels++;}
    }}
    if(!inkPixels||maxX<minX||!inside({x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1},v.width,v.height,v.safePx))fail(`文字「${layer.id}」无有效字形或超出安全区;ink=${inkPixels};bounds=${minX},${minY},${maxX},${maxY}`);
    if(visiblePixels/inkPixels<.95)fail(`文字「${layer.id}」最终可见像素或底图对比不足`);
    layer.src=mask.toDataURL('image/png');release(mask);
    check('text-visible',`ink=${inkPixels};visibleContrast3=${visiblePixels};bounds=${minX},${minY},${maxX},${maxY};safe=${v.safePx}`,layer.id);
  }
  const png=canvas.toDataURL('image/png'),bytes=pngBytes(png),outputSize=pngSize(bytes),sha256=await digest(bytes);guard();
  const decoded=await renderer.loadImage(png);guard();if(outputSize.width!==v.width||outputSize.height!==v.height||dimensions(decoded).width!==v.width||dimensions(decoded).height!==v.height)fail('最终PNG真实解码尺寸不符');
  check('png-bytes',`${v.width}x${v.height};bytes=${bytes.length};SHA256=${sha256}`);
  const signature=await digest(new TextEncoder().encode(stable({contract:{...contract,variants:contract.variants.filter(r=>r.id===v.id)},spec:{...spec,variants:[v]},identity,variantId:v.id,fonts:fonts.filter(f=>job.texts.some(t=>t.fontPostScriptName===f.postScriptName)).sort((a,b)=>a.postScriptName.localeCompare(b.postScriptName)),inputs:assets.map(({bytes:_,...a})=>a).sort((a,b)=>a.id.localeCompare(b.id))})));guard();
  job.previewSrc=png;job.stage='review_result';release(canvas);guard();
  return {job,png,bytes,sha256,signature,source:{src:sourceSrc,bytes:sourceBytes,sha256:sourceHash},checks};
  } finally {for(const c of ownedCanvases){c.width=c.height=1;}ownedCanvases.clear();}
}
