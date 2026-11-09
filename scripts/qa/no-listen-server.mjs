/** 隔离 QA 的内存传输：Windows 保留端口时不绑定套接字，HTTP/WS 仍走原伪服务处理器。 */
import {PassThrough, Writable} from 'node:stream';
import {EventEmitter} from 'node:events';

export function virtualListen(server, port) {
  server.address = () => ({address:'127.0.0.1', family:'IPv4', port});
  server.listen = function (...args) {queueMicrotask(()=>{this.emit('listening');args.find(a=>typeof a==='function')?.();});return this;};
  server.close = function (callback) {queueMicrotask(()=>{this.emit('close');callback?.();});return this;};
  return server;
}

export async function prepareVirtualVite(server, port) {
  // Vite 的原 listen 包装器负责这两步；替换套接字监听前先完成同样的插件/依赖初始化。
  await server.environments.client.pluginContainer.buildStart();
  await Promise.all(Object.values(server.environments).map(environment=>environment.listen(server)));
  virtualListen(server.httpServer,port);
}

export async function routeVirtualServer(page, server, port) {
  const origin = `http://127.0.0.1:${port}`;
  await page.route(origin+'/**', async route => {
    const request = route.request(), url = new URL(request.url()), req = new PassThrough();
    Object.assign(req, {url:url.pathname+url.search, method:request.method(), headers:{...request.headers(),host:url.host}, httpVersion:'1.1', socket:{remoteAddress:'127.0.0.1'}, connection:{remoteAddress:'127.0.0.1'}});
    const chunks=[], headers={};
    const res = new Writable({write(chunk, _encoding, done){chunks.push(Buffer.from(chunk));done();}});
    res.statusCode=200;
    res.setHeader=(key,value)=>{headers[key.toLowerCase()]=value;return res;};
    res.getHeader=key=>headers[key.toLowerCase()];res.getHeaders=()=>headers;
    res.hasHeader=key=>key.toLowerCase() in headers;res.removeHeader=key=>delete headers[key.toLowerCase()];
    res.writeHead=(status,reason,values)=>{res.statusCode=status;for(const [key,value]of Object.entries(values??(typeof reason==='object'?reason:{})))res.setHeader(key,value);res.headersSent=true;return res;};
    res.flushHeaders=()=>{res.headersSent=true;};
    const done=new Promise((resolve,reject)=>{res.once('finish',resolve);res.once('error',reject);});
    const body=request.postDataBuffer();if(body)req.write(body);req.end();
    try {
      server.emit('request',req,res);await done;
      await route.fulfill({status:res.statusCode,headers:Object.fromEntries(Object.entries(headers).map(([k,v])=>[k,Array.isArray(v)?v.join(', '):String(v)])),body:Buffer.concat(chunks)});
    } catch(error) {await route.fulfill({status:500,body:String(error)});}
  });
  await page.routeWebSocket(`ws://127.0.0.1:${port}/**`, ws => {
    let closed=false;
    const socket=new EventEmitter();socket.destroyed=false;socket.writable=true;
    socket.write=data=>{
      if(closed)return false;
      if(typeof data==='string'&&data.startsWith('HTTP/'))return true;
      const frame=Buffer.from(data),opcode=frame[0]&15;
      if(opcode===8){socket.end();return true;}
      if(opcode!==1)return true;
      let length=frame[1]&127,offset=2;
      if(length===126){length=frame.readUInt16BE(2);offset=4;}
      if(length===127){length=Number(frame.readBigUInt64BE(2));offset=10;}
      ws.send(frame.subarray(offset,offset+length).toString());return true;
    };
    socket.end=socket.destroy=()=>{if(!closed){closed=true;socket.destroyed=true;socket.writable=false;socket.emit('close');void ws.close();}return socket;};
    ws.onClose(()=>{if(!closed){closed=true;socket.destroyed=true;socket.emit('close');}});
    ws.onMessage(data=>socket.emit('data',Buffer.isBuffer(data)?data:Buffer.from(data)));
    const url=new URL(ws.url());
    const req={url:url.pathname+url.search,headers:{'sec-websocket-key':'cDE3LWEzLW9mZmxpbmUtd3M='}};
    server.emit('upgrade',req,socket,Buffer.alloc(0));
  });
}
