/** 旧 CLI 布局用例的隔离 Vite 子进程，复用同一受限配置。 */
import {createServer} from './p13-integ-vite.mjs';
const port=Number(process.env.MOMO_QA_PORT??process.argv[2]??1473);
process.env.MOMO_P13_INTEG='1';
const server=await createServer({configFile:false,root:process.cwd(),esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/vector-rebuild.html']},server:{host:'::1',port,strictPort:true,hmr:false,open:false},logLevel:'error'});
await server.listen();console.log(`http://[::1]:${port}`);
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,async()=>{await server.close();process.exit(0);});
