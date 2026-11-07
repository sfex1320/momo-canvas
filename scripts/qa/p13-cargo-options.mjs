/** 覆盖仓库 Cargo 配置中的 force TEMP，子进程也只能写当前工作区缓存。 */
import {resolve} from 'node:path';
export function cargoEnvArgs(temp){
 const dir=resolve(temp).replaceAll('\\','/');if(!/^G:\//i.test(dir))throw Error('Cargo 临时目录必须在 G 盘');
 return ['TEMP','TMP','TMPDIR'].flatMap(key=>['--config',`env.${key}.value=${JSON.stringify(dir)}`,'--config',`env.${key}.force=true`]);
}
