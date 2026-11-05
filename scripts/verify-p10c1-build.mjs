/** 与项目 build 相同的 tsc + Vite，配置加载和产物固定在本 worktree 的 G 盘缓存。 */
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {build} from 'vite';
const check=spawnSync(process.execPath,['node_modules/typescript/bin/tsc','--noEmit'],{stdio:'inherit',env:process.env,windowsHide:true});
if(check.status!==0)process.exit(check.status??1);
await build({configLoader:'runner',cacheDir:join(resolve(process.env.TEMP??'work/build-cache/p10c1'),'vite-build'),build:{outDir:join(resolve(process.env.TEMP??'work/build-cache/p10c1'),'dist')}});
