/** 本轮完整门禁：逐命令保存真实退出码、耗时和日志；不启动原生应用。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const dir='docs/qa/structured-simplify-20261103';await fs.mkdir(dir,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=path.resolve('work/build-cache/tmp');
Object.assign(process.env,{STRUCTURED_PERF_EVIDENCE:dir,STRUCTURED_ADJUST_EVIDENCE:dir+'/adjust-ui',STRUCTURED_DEVICE_EVIDENCE:dir+'/ui-final',STRUCTURED_AUDIT_EVIDENCE:dir+'/audit-flow',STRUCTURED_SLIM_EVIDENCE:dir+'/legacy',STRUCTURED_HOTKEYS_EVIDENCE:dir+'/canvas-hotkeys'});
const rows=[];
const run=(id,args,env={})=>{
 const startedAt=new Date().toISOString(),start=performance.now(),r=spawnSync(process.execPath,args,{env:{...process.env,...env},encoding:'utf8',maxBuffer:64*1024*1024});
 fs.writeFile(`${dir}/${id}.log`,(r.stdout??'')+(r.stderr??'')).catch(console.error);
 const row={id,command:['node',...args].join(' '),startedAt,elapsedMs:performance.now()-start,exit:r.status,error:r.error?.message};rows.push(row);console.log(id,'EXIT',r.status);return row;
};
run('tsc',['node_modules/typescript/bin/tsc','--noEmit']);
run('build',['C:/Users/96311/AppData/Local/pnpm/.tools/pnpm/10.33.2_tmp_49240_0/node_modules/pnpm/bin/pnpm.cjs','build']);
const tests=['svg-audit','svg-structure',...['unit','panel','i3b','manual','refit','client','checkpoint','parallel-fit','parallel-chrome','parity','compute','speed','simplify'].map(s=>'structured-'+s),'alpha',...['ui','ui-actions','lifecycle','core'].map(s=>'rebuild-'+s)];
for(const test of tests){run('test-vector-'+test,['scripts/test-vector-'+test+'.mjs']);await fs.writeFile(`${dir}/regression.json`,JSON.stringify(rows,null,2));}
for(let i=1;i<=3;i++){run('structured-adjust-'+i,['scripts/qa/structured-adjust.mjs'],{STRUCTURED_ADJUST_RUN:String(i)});await fs.writeFile(`${dir}/regression.json`,JSON.stringify(rows,null,2));}
for(const qa of ['vector-svg-audit-flow','vector-slim','structured-device-ui','canvas-hotkeys']){run(qa,['scripts/qa/'+qa+'.mjs']);await fs.writeFile(`${dir}/regression.json`,JSON.stringify(rows,null,2));}
run('test-hotkeys',['scripts/test-hotkeys.mjs']);await fs.writeFile(`${dir}/regression.json`,JSON.stringify(rows,null,2));
process.exitCode=rows.some(r=>r.exit!==0)?1:0;
