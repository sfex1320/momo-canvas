/** 皮肤质感端到端接线：真实 runner 与包装，原生命令/文件系统边界使用内存替身。 */
process.env.MOMO_QA_SKIN_ONLY = '1';
process.env.MOMO_QA_CACHE ??= 'work/build-cache/up-s3/skin';
process.env.MOMO_QA_EVIDENCE ??= 'work/build-cache/up-s3/skin/evidence';
process.env.MOMO_QA_PORT ??= '1580';
await import('./test-enhance-engines.mjs');
