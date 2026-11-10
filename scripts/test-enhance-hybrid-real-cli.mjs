/** 验收工具自身的 PSNR 硬门：正确结果退出 0；旧像素指标通过但劣于高清原稿时退出 1。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w11fix/cli-test');
const evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-hybrid-real-cli");
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=cache;
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const require=createRequire(path.resolve('package.json')),pkg=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));
const {createCanvas}=require(path.resolve('node_modules/.pnpm',pkg,'node_modules/@napi-rs/canvas')),checks=[];
for(const [name,shape,wantCode] of [['uniform',false,0],['reference-loss',true,1]]){
  try{
    const dir=path.join(cache,name);await fs.mkdir(dir,{recursive:true});const source=createCanvas(80,60),s=source.getContext('2d');s.fillStyle='rgb(245,235,215)';s.fillRect(0,0,80,60);
    if(shape){s.fillStyle='rgb(24,110,190)';s.fillRect(16,13,49,35);}
    const local=createCanvas(160,120),l=local.getContext('2d');l.imageSmoothingEnabled=false;l.drawImage(source,0,0,160,120);
    const sourceFile=path.join(dir,'source.png'),localFile=path.join(dir,'local-synthetic-nearest.png'),out=path.join(dir,'out');
    await fs.writeFile(sourceFile,await source.encode('png'));await fs.writeFile(localFile,await local.encode('png'));
    const args=['scripts/p18-hybrid-real.mjs','--source',sourceFile,'--local',localFile,'--gt',localFile,'--out',out];
    const run=spawnSync(process.execPath,args,{cwd:root,env:{...process.env,MOMO_QA_CACHE:path.join(dir,'cache'),TEMP:dir,TMP:dir,TMPDIR:dir},encoding:'utf8',timeout:90000});
    await fs.writeFile(path.join(evidence,name+'.log'),run.stdout+'\n'+run.stderr);
    assert.ifError(run.error);assert.equal(run.status,wantCode,run.stdout+'\n'+run.stderr);
    const report=JSON.parse(await fs.readFile(path.join(out,'report.json'),'utf8'));
    assert.equal(report.quality.passed,!shape);assert.equal(report.exitCode,wantCode);assert.equal(report.quality.local.db,'Infinity');
    if(shape){assert.equal(report.usedLocal,false,'测试须覆盖已经通过旧像素回评的合成');assert.equal(report.quality.lossDb,'Infinity');}
    else{assert.equal(report.quality.hybrid.db,'Infinity');assert.equal(report.quality.lossDb,0);}
    assert.equal(report.crops.length,3);checks.push({name,exitCode:0,childExitCode:run.status,quality:report.quality});console.log('通过：'+name+'，CLI 退出 '+run.status);
  }catch(e){checks.push({name,exitCode:1,error:e.stack});console.error('失败：'+name+' / '+e.message);}
}
await fs.writeFile(path.join(evidence,'summary.json'),JSON.stringify({checks,fixtures:'合成最近邻，仅验证验收工具；不是 Rust 实图验收'},null,2));
process.exitCode=checks.some(r=>r.exitCode)?1:0;
