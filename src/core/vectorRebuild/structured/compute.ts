/** 整数 WebGL2 核心分类；浮点颜色量化、几何拟合不冒称 GPU。 */
import type {ComputeDevice,ComputeReport,CoreBlackMetrics,NumericArray,PaletteColor} from './types';
import {coreBlackMetrics} from './core';

const vertex=`#version 300 es
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0,1);}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
precision highp usampler2D;
uniform isampler2D sourceLabels;
uniform usampler2D rendered;
uniform ivec3 palette[6];
uniform int colors;
uniform int black;
uniform ivec2 size;
layout(location=0) out uvec4 flags;
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);int label=texelFetch(sourceLabels,p,0).r;
 if(label<0){flags=uvec4(0);return;}
 uvec4 pixel=texelFetch(rendered,p,0);int best=2147483647,color=-1;
 for(int c=0;c<6;c++){if(c>=colors)break;ivec3 d=palette[c]-ivec3(pixel.rgb);int distance=d.r*d.r+d.g*d.g+d.b*d.b;if(distance<best){best=distance;color=c;}}
 bool ink=label==black,drawn=pixel.a>=128u&&color==black,core=true;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
   ivec2 q=p+ivec2(x,y);if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,size)))continue;
   int neighbor=texelFetch(sourceLabels,q,0).r;if(neighbor<0||(neighbor==black)!=ink)core=false;
 }
 uint value=(ink?1u:0u)|(ink&&!drawn?2u:0u)|(core&&ink?4u:0u)|(core&&!ink?8u:0u)|(core&&ink&&!drawn?16u:0u)|(core&&!ink&&drawn?32u:0u);
 flags=uvec4(value,0,0,255);
}`;

function gpuFlags(labels:NumericArray,rgba:NumericArray,palette:Pick<PaletteColor,'rgb'>[],black:number,w:number,h:number){
  if(typeof OffscreenCanvas==='undefined')throw Error('当前环境没有离屏 WebGL2');
  const canvas=new OffscreenCanvas(w,h),gl=canvas.getContext('webgl2',{antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false});
  if(!gl)throw Error('WebGL2 不可用');
  const textures:WebGLTexture[]=[],shaders:WebGLShader[]=[],program=gl.createProgram(),frame=gl.createFramebuffer();
  try{
    const debug=gl.getExtension('WEBGL_debug_renderer_info'),renderer=String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL??gl.RENDERER));
    if(/swiftshader|llvmpipe|software|softpipe|basic render/i.test(renderer))throw Error(`WebGL2 为软件渲染（${renderer}）`);
    if(w>gl.getParameter(gl.MAX_TEXTURE_SIZE)||h>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error('图像超过 GPU 纹理尺寸上限');
    if(palette.length>6)throw Error('GPU 主色数超出6色');
    for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
      const shader=gl.createShader(type);if(!shader)throw Error('GPU 着色器创建失败');shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(`GPU 着色器编译失败：${gl.getShaderInfoLog(shader)}`);gl.attachShader(program!,shader);
    }
    gl.linkProgram(program!);if(!gl.getProgramParameter(program!,gl.LINK_STATUS))throw Error(`GPU 检查程序链接失败：${gl.getProgramInfoLog(program!)}`);gl.useProgram(program);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.pixelStorei(gl.PACK_ALIGNMENT,1);
    const texture=(unit:number,internal:number,format:number,type:number,data:ArrayBufferView|null)=>{
      const t=gl.createTexture();if(!t)throw Error('GPU 纹理创建失败');textures.push(t);gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D,0,internal,w,h,0,format,type,data);return t;
    };
    texture(0,gl.R32I,gl.RED_INTEGER,gl.INT,Int32Array.from(labels));
    texture(1,gl.RGBA8UI,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,Uint8Array.from(rgba));
    const target=texture(2,gl.RGBA8UI,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,null);
    gl.uniform1i(gl.getUniformLocation(program!,'sourceLabels'),0);gl.uniform1i(gl.getUniformLocation(program!,'rendered'),1);
    const colors=new Int32Array(18);palette.forEach((c,i)=>colors.set(c.rgb,i*3));gl.uniform3iv(gl.getUniformLocation(program!,'palette[0]'),colors);
    gl.uniform1i(gl.getUniformLocation(program!,'colors'),palette.length);gl.uniform1i(gl.getUniformLocation(program!,'black'),black);gl.uniform2i(gl.getUniformLocation(program!,'size'),w,h);
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('GPU 整数帧缓冲不可用');
    gl.viewport(0,0,w,h);gl.drawArrays(gl.TRIANGLES,0,3);
    const bytes=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,bytes);
    if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('GPU 上下文丢失或像素读取失败');
    return {bytes,renderer};
  }finally{
    for(const t of textures)gl.deleteTexture(t);for(const s of shaders)gl.deleteShader(s);gl.deleteProgram(program);gl.deleteFramebuffer(frame);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

export async function checkCore(labels:NumericArray,rgba:NumericArray,palette:Pick<PaletteColor,'rgb'|'gradient'>[],black:number,w:number,h:number,device:ComputeDevice='auto'):Promise<{metrics:CoreBlackMetrics;report:ComputeReport}>{
  let reason:string|undefined;
  if(device!=='cpu')try{
    if(palette.some(c=>c.gradient))throw Error('渐变核心分类使用逐像素预测色，转 CPU');
    const {bytes,renderer}=gpuFlags(labels,rgba,palette,black,w,h),counts=[0,0,0,0,0,0];
    // GPU 完成逐像素最近主色/八邻域分类；CPU 只汇总整数标志，不重新分类。
    for(let i=0;i<bytes.length;i+=4)for(let k=0;k<6;k++)counts[k]+=(bytes[i]>>k)&1;
    const [blackPixels,renderMissingBlackPixels,coreBlackPixels,coreColorPixels,coreMissingBlackPixels,coreExtraBlackPixels]=counts;
    return {metrics:{blackPixels,renderMissingBlackPixels,renderMissingBlackRatio:renderMissingBlackPixels/(blackPixels||1),coreBlackPixels,coreColorPixels,coreMissingBlackPixels,coreExtraBlackPixels,coreMissingBlackRatio:coreMissingBlackPixels/(coreBlackPixels||1),coreExtraBlackRatio:coreExtraBlackPixels/(coreColorPixels||1),method:CORE_METHOD},report:{device:'GPU',renderer}};
  }catch(error){reason=(error instanceof Error?error.message:String(error)).slice(0,400);}
  const {diff:_,...metrics}=coreBlackMetrics(labels,rgba,palette,black,w,h);
  return {metrics,report:{device:'CPU',...(reason?{reason}:{})}};
}
// 同一度量定义保留在 CPU 实现；设备信息另存，不混入质量指标。
import {CORE_METHOD} from './core';
export const computeDetail=(report:ComputeReport)=>`栅格检查：${report.device}${report.reason?`（GPU 回退：${report.reason}）`:''}`;
