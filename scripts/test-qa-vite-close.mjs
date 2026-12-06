/** 真实 Vite 收尾中的迟到 addWatchFile 不得重新打开 Chokidar。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile,realpath} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer as originalCreateServer} from './qa/p13-integ-vite.mjs';
import {createServer as protectedCreateServer} from './qa/test-lifecycle.mjs';
const root=process.cwd(),dir=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/ux-p/vite-close-test');await mkdir(dir,{recursive:true});
const file=join(dir,'late-load.js');await writeFile(file,'export const result=1;');
const external=await realpath('node_modules/@xyflow/react/dist/style.css');
let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
const createServer=process.env.UXP_WATCHER_UNGUARDED==='1'?originalCreateServer:protectedCreateServer;
const server=await createServer({configFile:false,root,cacheDir:join(dir,'vite'),optimizeDeps:{noDiscovery:true,entries:[]},logLevel:'silent',server:{watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},plugins:[{name:'迟到监听竞态',async transform(code,id){if(id!==file.replaceAll('\\','/'))return;entered();await gate;this.addWatchFile(external);return code;}}]});
// 失败旧实现也必须有界收尾；此处只退出本测试自己，不杀其他进程。
const watchdog=setTimeout(()=>process.exit(1),10000);let failure;
try{
 const pending=server.transformRequest('/'+file.slice(root.length+1).replaceAll('\\','/')).catch(error=>error);
 await started;const closing=server.close();release();await closing;await pending;await new Promise(r=>setTimeout(r,100));
 const resources=process.getActiveResourcesInfo();console.log(JSON.stringify({watcherClosed:server.watcher.closed,resources,external}));
 assert.equal(server.watcher.closed,true,'迟到 addWatchFile 不得重开已关闭监听器');
 assert.equal(resources.includes('FSEventWrap'),false,'Vite close 后不得残留 FSWatcher');
 console.log('通过：真实 Vite 延迟转换在 close 中 addWatchFile，监听器保持关闭');
}catch(error){failure=error;throw error;}
finally{await server.watcher.close();clearTimeout(watchdog);if(failure)process.exitCode=1;}
