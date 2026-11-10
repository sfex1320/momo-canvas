import {resolve,join} from 'node:path';
/** 聚合入口复用驱动本轮的构建，独立运行仍只向 G 盘缓存构建。 */
export function productionBuildCommand(cache=process.env.MOMO_QA_CACHE??'work/build-cache/qa/aggregate'){
 if(process.env.MOMO_P13_INTEG==='1'&&process.env.MOMO_QA_DIST)return {command:process.execPath,args:['--input-type=module','-e',"import {access} from 'node:fs/promises';await access(process.env.MOMO_QA_DIST+'/index.html');console.log('复用回归驱动本轮生产构建：'+process.env.MOMO_QA_DIST);"]};
 return {command:process.execPath,args:['node_modules/vite/bin/vite.js','build','--configLoader','runner','--outDir',resolve(join(cache,'dist'))]};
}
