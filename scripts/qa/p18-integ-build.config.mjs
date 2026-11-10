import config from '../../vite.config.ts';
import {bundleReport} from '../p18-w4-bundle-report.mjs';
/** 同一次生产构建供 Worker、W4 首屏和面板共同读取；报告与 dist 同轮生成。 */
export default async(...args)=>{
 const base=await config(...args);
 return {...base,plugins:[...base.plugins,bundleReport(process.env.MOMO_QA_BUNDLE_REPORT)],build:{...base.build,sourcemap:'hidden'}};
};
