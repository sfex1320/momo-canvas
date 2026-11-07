/** 整数 WebGL2 核心分类；几何拟合仍由 CPU 处理。 */
import type {ComputeDevice,ComputeReport,CoreBlackMetrics,NumericArray,PaletteColor} from './types';
import {coreBlackMetrics,corePaletteSampler,CORE_METHOD} from './core';

export const CORE_GPU_MAX_COLORS=32;
// 色板与渐变层索引各占32个向量，另留8个给尺寸、采样器等常量。
const CORE_GPU_UNIFORM_VECTORS=CORE_GPU_MAX_COLORS*2+8;
export const CORE_GPU_PREDICTION_BYTES=32*1024*1024;
const CORE_GPU_TILE_PIXELS=131072;
// highp Float32 色差平方的误差保守界；临界像素用原 Float64 插值核验。
const CORE_GPU_DISTANCE_EPSILON=.5;
const vertex=`#version 300 es
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0,1);}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
precision highp usampler2D;
precision highp usampler2DArray;
uniform isampler2D sourceLabels;
uniform usampler2D rendered;
uniform usampler2DArray predicted;
uniform ivec3 palette[${CORE_GPU_MAX_COLORS}];
uniform int predictedLayer[${CORE_GPU_MAX_COLORS}];
uniform int colors;
uniform int black;
uniform int tileTop;
uniform int hasPredictions;
uniform ivec2 size;
layout(location=0) out uvec4 flags;
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);int label=texelFetch(sourceLabels,p,0).r;
 if(label<0){flags=uvec4(0);return;}
 uvec4 pixel=texelFetch(rendered,p,0);float best=1e20,blackDistance=1e20,otherDistance=1e20;int color=-1;
 for(int c=0;c<${CORE_GPU_MAX_COLORS};c++){
  if(c>=colors)break;float distance;
  if(predictedLayer[c]>=0){uvec4 bits=texelFetch(predicted,ivec3(p.x,p.y-tileTop,predictedLayer[c]),0);vec3 d=uintBitsToFloat(bits.rgb)-vec3(pixel.rgb);distance=d.r*d.r+d.g*d.g+d.b*d.b;}
  else {ivec3 d=palette[c]-ivec3(pixel.rgb);distance=float(d.r*d.r+d.g*d.g+d.b*d.b);}
  if(distance<best){best=distance;color=c;}if(c==black)blackDistance=distance;else otherDistance=min(otherDistance,distance);
 }
 bool ink=label==black,drawn=pixel.a>=128u&&color==black,core=true;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  ivec2 q=p+ivec2(x,y);if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,size)))continue;
  int neighbor=texelFetch(sourceLabels,q,0).r;if(neighbor<0||(neighbor==black)!=ink)core=false;
 }
 uint value=(ink?1u:0u)|(ink&&!drawn?2u:0u)|(core&&ink?4u:0u)|(core&&!ink?8u:0u)|(core&&ink&&!drawn?16u:0u)|(core&&!ink&&drawn?32u:0u);
 if(hasPredictions!=0&&pixel.a>=128u&&abs(blackDistance-otherDistance)<=${CORE_GPU_DISTANCE_EPSILON})value|=64u;
 flags=uvec4(value,0,0,255);
}`;

function gpuFlags(labels:NumericArray,rgba:NumericArray,palette:Pick<PaletteColor,'rgb'|'gradient'>[],black:number,w:number,h:number){
 if(typeof OffscreenCanvas==='undefined')throw Error('当前环境没有离屏 WebGL2');
 const canvas=new OffscreenCanvas(w,h),gl=canvas.getContext('webgl2',{antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false});
 if(!gl)throw Error('WebGL2 不可用');
 const textures:WebGLTexture[]=[],shaders:WebGLShader[]=[],program=gl.createProgram(),frame=gl.createFramebuffer();
 try{
  const debug=gl.getExtension('WEBGL_debug_renderer_info'),renderer=String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL??gl.RENDERER));
  if(/swiftshader|llvmpipe|software|softpipe|basic render/i.test(renderer))throw Error(`WebGL2 为软件渲染（${renderer}）`);
  if(w>gl.getParameter(gl.MAX_TEXTURE_SIZE)||h>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error('图像超过 GPU 纹理尺寸上限');
  const uniformVectors=Number(gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS));
  if(uniformVectors<CORE_GPU_UNIFORM_VECTORS)throw Error(`GPU fragment uniform 上限 ${uniformVectors}，32色检查需要 ${CORE_GPU_UNIFORM_VECTORS}`);
  if(palette.length>CORE_GPU_MAX_COLORS)throw Error(`GPU 实际主色数 ${palette.length} 超过 ${CORE_GPU_MAX_COLORS} 色上限`);
  if(!program||!frame)throw Error('GPU 程序或帧缓冲创建失败');
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
   const shader=gl.createShader(type);if(!shader)throw Error('GPU 着色器创建失败');shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(`GPU 着色器编译失败：${gl.getShaderInfoLog(shader)}`);gl.attachShader(program,shader);
  }
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(`GPU 检查程序链接失败：${gl.getProgramInfoLog(program)}`);gl.useProgram(program);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.pixelStorei(gl.PACK_ALIGNMENT,1);
  const texture=(unit:number,internal:number,format:number,type:number,data:ArrayBufferView|null)=>{
   const t=gl.createTexture();if(!t)throw Error('GPU 纹理创建失败');textures.push(t);gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   gl.texImage2D(gl.TEXTURE_2D,0,internal,w,h,0,format,type,data);return t;
  };
  texture(0,gl.R32I,gl.RED_INTEGER,gl.INT,Int32Array.from(labels));
  texture(1,gl.RGBA8UI,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,rgba instanceof Uint8ClampedArray?new Uint8Array(rgba.buffer,rgba.byteOffset,rgba.byteLength):Uint8Array.from(rgba));
  const target=texture(2,gl.RGBA8UI,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,null);
  const gradientIndices=palette.map((c,i)=>c.gradient||c.rgb.some(v=>!Number.isInteger(v))?i:-1).filter(i=>i>=0),layers=new Int32Array(CORE_GPU_MAX_COLORS).fill(-1);
  gradientIndices.forEach((c,i)=>layers[c]=i);
  if(gradientIndices.length>gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS))throw Error('渐变层超过 GPU 数组纹理上限');
  const tileRows=Math.max(1,Math.min(h,Math.floor(CORE_GPU_TILE_PIXELS/w),Math.floor(CORE_GPU_PREDICTION_BYTES/(w*16*Math.max(1,gradientIndices.length)))));
  const prediction=gl.createTexture();if(!prediction)throw Error('GPU 预测纹理创建失败');textures.push(prediction);gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D_ARRAY,prediction);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA32UI,gradientIndices.length?w:1,gradientIndices.length?tileRows:1,Math.max(1,gradientIndices.length),0,gl.RGBA_INTEGER,gl.UNSIGNED_INT,null);
  const colors=new Int32Array(CORE_GPU_MAX_COLORS*3);palette.forEach((c,i)=>colors.set(c.rgb,i*3));
  gl.uniform3iv(gl.getUniformLocation(program,'palette[0]'),colors);gl.uniform1iv(gl.getUniformLocation(program,'predictedLayer[0]'),layers);
  for(const [name,unit] of [['sourceLabels',0],['rendered',1],['predicted',3]] as const)gl.uniform1i(gl.getUniformLocation(program,name),unit);
  gl.uniform1i(gl.getUniformLocation(program,'colors'),palette.length);gl.uniform1i(gl.getUniformLocation(program,'black'),black);gl.uniform2i(gl.getUniformLocation(program,'size'),w,h);gl.uniform1i(gl.getUniformLocation(program,'hasPredictions'),gradientIndices.length?1:0);
  gl.bindFramebuffer(gl.FRAMEBUFFER,frame);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('GPU 整数帧缓冲不可用');
  const floats=new Float32Array(w*tileRows*4*gradientIndices.length),bits=new Uint32Array(floats.buffer),bytes=new Uint8Array(w*tileRows*4),counts=[0,0,0,0,0,0],{sample,nearest}=corePaletteSampler(palette);
  for(let top=0;top<h;top+=tileRows){
   const rows=Math.min(tileRows,h-top);
   for(let layer=0;layer<gradientIndices.length;layer++)for(let y=0;y<rows;y++)for(let x=0;x<w;x++){
    const rgb=sample(gradientIndices[layer],x+.5,y+top+.5),offset=((layer*rows+y)*w+x)*4;for(let k=0;k<3;k++)floats[offset+k]=rgb[k];
   }
   if(gradientIndices.length)gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,0,w,rows,gradientIndices.length,gl.RGBA_INTEGER,gl.UNSIGNED_INT,bits.subarray(0,w*rows*4*gradientIndices.length));
   gl.uniform1i(gl.getUniformLocation(program,'tileTop'),top);gl.viewport(0,top,w,rows);gl.drawArrays(gl.TRIANGLES,0,3);
   gl.readPixels(0,top,w,rows,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,bytes.subarray(0,w*rows*4));
   if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('GPU 上下文丢失或像素读取失败');
   for(let j=0;j<w*rows;j++){
    let flags=bytes[j*4];
    if(flags&64){const i=top*w+j,drawn=rgba[i*4+3]>=128&&nearest(rgba,i,j%w,top+Math.floor(j/w))===black;flags&=~(2|16|32|64);if((flags&1)&&!drawn)flags|=2;if((flags&4)&&!drawn)flags|=16;if((flags&8)&&drawn)flags|=32;}
    counts[0]+=flags&1;counts[1]+=(flags>>1)&1;counts[2]+=(flags>>2)&1;counts[3]+=(flags>>3)&1;counts[4]+=(flags>>4)&1;counts[5]+=(flags>>5)&1;
   }
  }
  return {counts,renderer};
 }finally{
  for(const t of textures)gl.deleteTexture(t);for(const s of shaders)gl.deleteShader(s);gl.deleteProgram(program);gl.deleteFramebuffer(frame);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
 }
}

export async function checkCore(labels:NumericArray,rgba:NumericArray,palette:Pick<PaletteColor,'rgb'|'gradient'>[],black:number,w:number,h:number,device:ComputeDevice='auto'):Promise<{metrics:CoreBlackMetrics;report:ComputeReport}>{
 let reason:string|undefined;
 if(device!=='cpu')try{
  const {counts,renderer}=gpuFlags(labels,rgba,palette,palette[black]?.gradient?-2:black,w,h);
  const [blackPixels,renderMissingBlackPixels,coreBlackPixels,coreColorPixels,coreMissingBlackPixels,coreExtraBlackPixels]=counts;
  return {metrics:{blackPixels,renderMissingBlackPixels,renderMissingBlackRatio:renderMissingBlackPixels/(blackPixels||1),coreBlackPixels,coreColorPixels,coreMissingBlackPixels,coreExtraBlackPixels,coreMissingBlackRatio:coreMissingBlackPixels/(coreBlackPixels||1),coreExtraBlackRatio:coreExtraBlackPixels/(coreColorPixels||1),method:CORE_METHOD},report:{device:'GPU',renderer}};
 }catch(error){reason=(error instanceof Error?error.message:String(error)).slice(0,400);}
 const {diff:_,...metrics}=coreBlackMetrics(labels,rgba,palette,black,w,h);
 return {metrics,report:{device:'CPU',...(reason?{reason}:{})}};
}
export const computeDetail=(report:ComputeReport)=>`栅格检查：${report.device}${report.reason?`（GPU 回退：${report.reason}）`:''}`;
