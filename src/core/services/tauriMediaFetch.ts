// Copyright 2019-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT
// 依据本机 @tauri-apps/plugin-http 2.5.9 dist-js/index.js 的官方 IPC/流协议适配。
// 本机来源：node_modules/@tauri-apps/plugin-http/dist-js/index.js；上游：https://github.com/tauri-apps/plugins-workspace
// 仅媒体 GET/HEAD 显式使用：恢复 Rust UTF-8 头值的原始字节表示，不修改插件或权限范围。
import {invoke} from '@tauri-apps/api/core';
import type {ClientOptions} from '@tauri-apps/plugin-http';

type NativeResponse={status:number;statusText:string;url:string;headers:Array<[string,string]>;rid:number};
const ERROR_REQUEST_CANCELLED='Request cancelled';

/** 浏览器 Headers 使用 ByteString；只重编码超出 Latin-1 的值，ASCII/既有 Latin-1 原样保留。 */
function responseByteString(value:string):string {
  if(!/[^\u0000-\u00ff]/.test(value))return value;
  let result='';for(const byte of new TextEncoder().encode(value))result+=String.fromCharCode(byte);
  return result;
}

export async function tauriMediaFetch(input:URL|Request|string,init?:RequestInit&ClientOptions):Promise<Response> {
  const signal=init?.signal??(input instanceof Request?input.signal:undefined);
  if(signal?.aborted)throw Error(ERROR_REQUEST_CANCELLED);
  if(init?.body!=null)throw Error('媒体读取仅允许无请求体的GET/HEAD');
  const {maxRedirections,connectTimeout,proxy,danger,...requestInit}=init??{};
  const req=new Request(input,requestInit);
  if(!['GET','HEAD'].includes(req.method)||req.body!==null)throw Error('媒体读取仅允许无请求体的GET/HEAD');
  const headers=init?.headers instanceof Headers?new Headers(init.headers):new Headers(init?.headers);
  for(const [key,value]of req.headers)if(!headers.get(key))headers.set(key,value);
  const mappedHeaders=Array.from(headers.entries());
  if(signal?.aborted)throw Error(ERROR_REQUEST_CANCELLED);
  let requestRid:number|undefined,responseRid:number|undefined,bodyClosed=false;
  let requestCancellation:Promise<void>|undefined,bodyCancellation:Promise<void>|undefined;
  let streamController:ReadableStreamDefaultController<Uint8Array>|undefined;
  const cleanup=()=>signal?.removeEventListener('abort',abort);
  const cancelRequest=():Promise<void>=>{
    if(requestRid===undefined)return Promise.resolve();
    return requestCancellation??=invoke<void>('plugin:http|fetch_cancel',{rid:requestRid}).catch(()=>{});
  };
  const dropBody=():Promise<void>=>{
    if(bodyClosed)return bodyCancellation??Promise.resolve();
    bodyClosed=true;cleanup();
    return bodyCancellation=responseRid===undefined?Promise.resolve():invoke<void>('plugin:http|fetch_cancel_body',{rid:responseRid}).catch(()=>{});
  };
  const abort=()=>{
    if(responseRid===undefined){void cancelRequest();return;}
    try{streamController?.error(Error(ERROR_REQUEST_CANCELLED));}catch{/* 已关闭的流无需再次报错。 */}
    void dropBody();
  };
  signal?.addEventListener('abort',abort,{once:true});
  try {
    requestRid=await invoke<number>('plugin:http|fetch',{clientConfig:{method:req.method,url:req.url,headers:mappedHeaders,data:null,maxRedirections,connectTimeout,proxy,danger}});
    if(signal?.aborted){await cancelRequest();throw Error(ERROR_REQUEST_CANCELLED);}
    const native=await invoke<NativeResponse>('plugin:http|fetch_send',{rid:requestRid});
    responseRid=native.rid;
    if(signal?.aborted){await dropBody();throw Error(ERROR_REQUEST_CANCELLED);}
    // 在建立可拉取的流之前校验响应头；非法名称/CRLF仍交给浏览器拒绝，catch会释放body RID。
    const safeHeaders=new Headers(native.headers.map(([name,value]):[string,string]=>[name,responseByteString(value)]));
    const statusText=responseByteString(native.statusText);
    const noBody=req.method==='HEAD'||[101,103,204,205,304].includes(native.status);
    const body=noBody?null:new ReadableStream<Uint8Array>({
      start(controller){streamController=controller;},
      async pull(controller){
        if(bodyClosed)return;
        try {
          const data=await invoke<ArrayBuffer|number[]>('plugin:http|fetch_read_body',{rid:responseRid});
          if(bodyClosed)return;
          const bytes=new Uint8Array(data as ArrayBuffer),last=bytes[bytes.byteLength-1];
          if(!bytes.byteLength||last!==0&&last!==1)throw Error('媒体读取返回了无效流标记');
          if(last===1){bodyClosed=true;cleanup();controller.close();return;} // Rust在EOF已释放RID。
          controller.enqueue(bytes.slice(0,-1));
        }catch(error){if(!bodyClosed){controller.error(error);await dropBody();}}
      },
      cancel(){return dropBody();},
    });
    const decorate=(response:Response):Response=>{
      Object.defineProperty(response,'url',{value:native.url,writable:false});
      Object.defineProperty(response,'headers',{value:new Headers(safeHeaders),writable:false});
      const originalClone=response.clone.bind(response);
      Object.defineProperty(response,'clone',{value:()=>decorate(originalClone())});
      return response;
    };
    const response=decorate(new Response(body,{status:native.status,statusText}));
    if(noBody)await dropBody();
    return response;
  }catch(error){if(responseRid===undefined)await cancelRequest();else await dropBody();cleanup();throw error;}
}
