/** 集成回归共用 Vite 约束；测试入口和业务断言仍由各脚本决定。 */
import {createServer as viteServer} from 'vite';
import {resolve,join} from 'node:path';
import {observeViteServer} from './deps-hook.mjs';
const report=server=>process.env.MOMO_QA_DEPS_OUT?Promise.resolve(server).then(observeViteServer):server;
export function createServer(options={}){
 if(process.env.MOMO_P13_INTEG!=='1')return report(viteServer(options));
 const include=['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/shallow','zustand/react/shallow','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/api/app','@tauri-apps/api/window','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http','@tauri-apps/plugin-opener','@tauri-apps/plugin-updater','@tauri-apps/plugin-process','@crabnebula/tauri-plugin-drag','pdfjs-dist','pdf-lib','opencc-js','opencc-js/t2cn'];
 return report(viteServer({...options,configLoader:'runner',cacheDir:resolve(process.env.MOMO_QA_VITE_CACHE??join(process.env.MOMO_QA_CACHE??'work/build-cache/p13-integ','vite')),
  optimizeDeps:{entries:[],...options.optimizeDeps,noDiscovery:true,include:[...new Set([...include,...options.optimizeDeps?.include??[]])]},server:{...options.server,port:Number(process.env.MOMO_QA_PORT??1473),strictPort:true,
   watch:{...options.server?.watch,ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}}));
}
