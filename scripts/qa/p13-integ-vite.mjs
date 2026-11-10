/** 集成回归共用 Vite 约束；测试入口和业务断言仍由各脚本决定。 */
import {resolve,join} from 'node:path';
import {observeViteServer} from './deps-hook.mjs';
const report=server=>process.env.MOMO_QA_DEPS_OUT?Promise.resolve(server).then(observeViteServer):server;
// W15：按需加载 Vite，只做 Node 打包的测试导入本文件时不加载 Vite；transformWithEsbuild 本就是异步 API，同名转发。
export async function transformWithEsbuild(...args){const {transformWithEsbuild:transform}=await import('vite');return transform(...args);}
export async function createServer(options={}){
 // 只做 Node 打包的测试也会导入此 helper；实际创建服务时才加载 Vite，避免误报缺模块图。
 const {createServer:viteServer}=await import('vite');
 options={...options,server:{...options.server,watch:{...options.server?.watch,ignored:['**/work/**','**/docs/**','**/src-tauri/**',...(Array.isArray(options.server?.watch?.ignored)?options.server.watch.ignored:[])]}}};
 if(process.env.MOMO_P13_INTEG!=='1')return report(viteServer(options));
 const include=['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/shallow','zustand/react/shallow','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/api/app','@tauri-apps/api/window','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http','@tauri-apps/plugin-opener','@tauri-apps/plugin-updater','@tauri-apps/plugin-process','@crabnebula/tauri-plugin-drag','pdfjs-dist','pdf-lib','opencc-js','opencc-js/t2cn'];
 return report(viteServer({...options,configLoader:'runner',cacheDir:resolve(process.env.MOMO_QA_VITE_CACHE??join(process.env.MOMO_QA_CACHE??'work/build-cache/p13-integ','vite')),
  optimizeDeps:{entries:[],...options.optimizeDeps,noDiscovery:true,include:[...new Set([...include,...options.optimizeDeps?.include??[]])]},server:{...options.server,port:Number(process.env.MOMO_QA_PORT??1473),strictPort:true,
   watch:{...options.server?.watch,ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}}));
}
