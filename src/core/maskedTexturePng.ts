import { PNG } from 'pdf-lib/es/utils/png';
import { blobDataUrl, checkImageSize, decodeImagePixels, type ImagePixels } from './imagePixels';
import { sniffImageBytes } from './services/imageResult';

const sizeError = '局部去纹理支持单边 8192 像素、总计 2400 万像素以内的图片';
const signature = new Uint8Array([137,80,78,71,13,10,26,10]);
type Frame = ImagePixels & { profile?: Uint8Array<ArrayBuffer>[] };

/** PNG 取直通道，避免 Canvas 预乘导致透明区的隐含颜色和低 Alpha 像素变色。 */
export async function decodeTextureFrame(bytes: ArrayBuffer, providedMime: string): Promise<Frame> {
  const input = new Uint8Array(bytes), mime = sniffImageBytes(input) ?? providedMime;
  if (mime === 'image/png') {
    if (input.length < 33) throw Error('PNG 文件不完整');
    const view = new DataView(bytes), width=view.getUint32(16), height=view.getUint32(20);
    checkImageSize(width,height,sizeError);
    if (!width || !height || input[24]>8) throw Error('局部去纹理需要 8 位或以下的 PNG，请先转换高位深图片');
    const profile: Uint8Array<ArrayBuffer>[]=[];
    for(let off=8;off+12<=input.length;){
      const length=view.getUint32(off),end=off+length+12,tag=String.fromCharCode(...input.subarray(off+4,off+8));
      if(end>input.length)throw Error('PNG 数据块不完整');
      if(tag==='acTL')throw Error('请选择单帧静态 PNG');
      if(['cHRM','gAMA','iCCP','sRGB','cICP','pHYs'].includes(tag))profile.push(input.slice(off,end));
      off=end;
    }
    const {rgbChannel,alphaChannel} = PNG.load(input);
    const data = new Uint8ClampedArray(width*height*4);
    for(let p=0;p<width*height;p++){
      data[p*4]=rgbChannel[p*3];data[p*4+1]=rgbChannel[p*3+1];data[p*4+2]=rgbChannel[p*3+2];data[p*4+3]=alphaChannel?.[p]??255;
    }
    return {data,width,height,profile};
  }
  // 无损 WebP 等含 Alpha 的输入必须直接复制解码帧，不能强制 RGBA 再预乘量化。
  if (mime === 'image/webp' && typeof ImageDecoder !== 'undefined' && await ImageDecoder.isTypeSupported(mime)) {
    const decoder=new ImageDecoder({data:bytes,type:mime,preferAnimation:false});
    try {
      const { image }=await decoder.decode({frameIndex:0});
      try {
        const width=image.visibleRect?.width??image.codedWidth,height=image.visibleRect?.height??image.codedHeight;
        checkImageSize(width,height,sizeError);
        const data=new Uint8ClampedArray(width*height*4);
        if(image.format==='BGRA'||image.format==='RGBA'){
          await image.copyTo(data);
          if(image.format==='BGRA')for(let i=0;i<data.length;i+=4){const r=data[i+2];data[i+2]=data[i];data[i]=r;}
          return {width,height,data};
        }
      }finally{image.close();}
    }finally{decoder.close();}
  }
  return decodeImagePixels({bytes,mime,sizeError});
}

const crcTable = Uint32Array.from({length:256},(_,n)=>{
  let c=n;for(let bit=0;bit<8;bit++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;
});
function pngChunk(tag: string, data: Uint8Array) {
  const result=new Uint8Array(12+data.length),view=new DataView(result.buffer);
  view.setUint32(0,data.length);
  for(let i=0;i<4;i++)result[4+i]=tag.charCodeAt(i);
  result.set(data,8);
  let crc=0xffffffff;for(let i=4;i<result.length-4;i++)crc=crcTable[(crc^result[i])&255]^(crc>>>8);
  view.setUint32(result.length-4,(crc^0xffffffff)>>>0);
  return result;
}

/** 用原始直 RGBA 写 PNG。经由 putImageData 再编码会损伤低 Alpha 区。 */
export async function encodeTexturePng(frame: Frame) {
  const {width,height,data}=frame, rowBytes=4*width;
  const scan=new Uint8Array((rowBytes+1)*height);
  for(let y=0;y<height;y++){
    const from=y*rowBytes,to=y*(rowBytes+1);scan[to]=1;
    for(let i=0;i<rowBytes;i++)scan[to+1+i]=data[from+i]-(i<4?0:data[from+i-4]);
  }
  const compressed=await new Response(new Blob([scan]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
  const header=new Uint8Array(13),view=new DataView(header.buffer);
  view.setUint32(0,width);view.setUint32(4,height);header[8]=8;header[9]=6;
  return blobDataUrl(new Blob([signature,pngChunk('IHDR',header),...(frame.profile??[]),pngChunk('IDAT',new Uint8Array(compressed)),pngChunk('IEND',new Uint8Array())],{type:'image/png'}));
}
