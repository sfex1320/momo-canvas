import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
// 复用上传压缩验收正文，启动隔离服务；所有图片模型请求由录制桩响应。
import {createServer as createNetServer} from 'node:net';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {createServer} from "./qa/test-lifecycle.mjs";
const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/g26-core/image-upload');
await mkdir(cache,{recursive:true});
async function freePort(){const socket=createNetServer();await new Promise((ok,fail)=>{socket.once('error',fail);socket.listen(0,'::1',ok);});const port=socket.address().port;await new Promise(ok=>socket.close(ok));return port;}
const port=process.env.MOMO_QA_PORT===undefined?await freePort():Number(process.env.MOMO_QA_PORT);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('MOMO_QA_PORT 必须是合法端口');
const server=await createServer({root,configLoader:'runner',cacheDir:path.join(cache,'vite-cache'),server:{host:'::1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
try{
  await server.listen();
  const code=await new Promise((done,fail)=>{const child=spawn(process.execPath,['scripts/qa/image-upload.mjs'],{cwd:root,env:{...process.env,MOMO_QA_PORT:String(port),MOMO_QA_EVIDENCE:process.env.MOMO_QA_EVIDENCE??path.join(cache,'evidence')},windowsHide:true,stdio:'inherit'});child.once('error',fail);child.once('close',code=>done(code??1));});
  process.exitCode=code;
}finally{await server.close();}

await finishSuite(process.exitCode??0);
