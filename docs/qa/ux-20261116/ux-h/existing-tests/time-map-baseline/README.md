# director-time-map：既有失败基线比对

结果：当前与 HEAD 都在 esbuild 构建阶段退出 1，均为同样 74 条缺失 mock 导出错误；没有运行到业务断言、模型调用或用户文件读写。

- HEAD：`b96db6e56853069a94d0984a77a197af49bc9fbe`
- 比对依据：错误文件路径 + 完整错误文字集合，忽略无语义的行列位置。
- `comparison.json`：`sameErrorSet: true`，`currentOnly: []`，`headOnly: []`。
- HEAD 通过只读 `git show <sha>:src/...` 提供 513 个源码文件；不创建工作树、不检出、不覆盖本工作区、不复制整仓。
- 原 `scripts/test-director-time-map.mjs`、原测试替身和同一 node_modules 依赖保持原样。
- 仅在临时 wrapper 拦截 esbuild 的源码 onLoad，其他模块和原测试控制流不变。

复现命令（先将 TEMP/TMP/TMPDIR/MOMO_QA_EVIDENCE 指向本目录）：

```powershell
$env:UX_H_BASELINE='1'
node work/build-cache/ux-h/existing-tests/time-map-baseline/run-source.mjs
# exit 1，HEAD 的 74 条既有构建错误
$env:UX_H_BASELINE='0'
node work/build-cache/ux-h/existing-tests/time-map-baseline/run-source.mjs
# exit 1，当前相同 74 条构建错误
node work/build-cache/ux-h/existing-tests/time-map-baseline/compare.mjs
# exit 0，sameErrorSet=true
```

完整错误列表在 `head-summary.json`、`current-summary.json`；输出在对应 `*-output.log`；退出码在对应 `*-exit-code.txt`。这是已确认的既有测试替身覆盖失败，不记为本轮验收通过；本任务未扩充 74 个无关执行边界替身。
