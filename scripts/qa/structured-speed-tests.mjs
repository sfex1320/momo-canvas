/** V3 顺序回归记录；保留命令、实际退出码和日志，不以最后一条命令掩盖失败。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=path.resolve('work/build-cache/tmp');
const dir='docs/qa/structured-speed-20261103',rows=[];
const files=(await fs.readdir('scripts')).filter(f=>/^test-vector-structured-.*\.mjs$/.test(f)&&!['test-vector-structured-refit.mjs'].includes(f));
files.push('test-vector-svg-structure.mjs','test-vector-parts-status.mjs','test-vector-rebuild-core.mjs','test-vector-rebuild-ui.mjs','test-vector-rebuild-ui-actions.mjs');
for(const name of files){
 const start=Date.now(),r=spawnSync(process.execPath,['scripts/'+name],{env:process.env,encoding:'utf8',maxBuffer:32*1024*1024});
 await fs.writeFile(`${dir}/${name}.log`,r.stdout+r.stderr);rows.push({command:'node scripts/'+name,exit:r.status,error:r.error?.message,elapsedMs:Date.now()-start});
 await fs.writeFile(dir+'/tests.json',JSON.stringify(rows,null,2));console.log(name,'EXIT',r.status);
}
process.exitCode=rows.some(r=>r.exit!==0)?1:0;
