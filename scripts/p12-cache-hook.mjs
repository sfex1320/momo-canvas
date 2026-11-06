/** 旧测试的编译产物离开只读 node_modules junction，断言与业务输入不变。 */
import {registerHooks} from 'node:module';
registerHooks({load(url,context,next){const result=next(url,context);if(result.source==null)return result;let source=typeof result.source==='string'?result.source:new TextDecoder().decode(result.source);
 if(url.includes('/scripts/test-poster-'))source=source.replaceAll('node_modules/.cache/poster-qa','work/build-cache/p12-group/poster-qa');
 if(url.endsWith('/scripts/p11-runtime-harness.mjs'))source=source.replaceAll('work/build-cache/p11-w4','work/build-cache/p12-group/p11-runtime');
 return {...result,source};}});
