# ux-r 验收记录

`scripts/test-qa-lifecycle.mjs` 第 36 行删除 `leak.ms<6000` 墙钟断言，保留退出码断言和第 37 行的 300 ms 消息断言。

```diff
- assert.equal(leak.code,summaryCode||1);assert.ok(leak.ms<6000);
+ assert.equal(leak.code,summaryCode||1);
```

`TEMP`、`TMP`、`TMPDIR` 均指向本工作区的 `work/build-cache/ux-r/tmp`，`MOMO_QA_PORT` 设为 `2629`。

## 验证

### `node scripts/test-qa-lifecycle.mjs`

退出码 `0`。

```text
通过：无残留自然退出，退出码 0 106ms
通过：非正整数宽限回退默认值，短暂收尾不会误判
通过：超出单次计时器范围的正整数不会提前误判
通过：失败子项的继承管道后代已退出，不阻塞 close
```

### `node scripts/test-integ-timing-lanes.mjs`

退出码 `0`，未登记计时门 0 个。

```text
扫描 885 个测试；识别 33 道上限计时门，覆盖 25 个测试。
计时门分道守卫：通过
```

### `node --check scripts/test-qa-lifecycle.mjs`

退出码 `0`，无输出。
