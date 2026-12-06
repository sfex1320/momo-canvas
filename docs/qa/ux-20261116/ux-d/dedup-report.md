# 本地编辑资产去重

- 修改 `src/core/stores/assetStore.ts`：新增可选 `CollectInput.deduplicate`。仅显式启用时，对 `fetchBytes` 实际读取的字节计算 SHA-256，写入既有 `contentHash`；不根据 URL 判定内容相同。
- 本地收录按队列串行核对和落库，八个并发同图请求只写一份文件、一个索引项。失败或守卫拒绝都会释放队列。
- 不成组的同字节结果在同一画布复用；成组结果必须同时匹配 `boardId/groupId/groupSlot` 才复用，保证两块内容相同的宫格仍各有位置。相同槽内容变化走既有替换逻辑并清理旧文件。
- 去重还要求资产类型相同；命中同槽时刷新组名、槽位及封面等组元数据，不改原 `model/prompt`。新的封面为真时清除同画布同组其他成员的封面标记，不再写一份文件。
- 最终窄范围审查补充：新字节插入/替换且设为封面时，同样清理同画布同组旧封面；同槽替换查找包含 `boardId`，避免不同画布使用相同调用方组 ID 时误删对方资产。
- 支持 `collect(input, { assertCurrent })` 与去重合用；排队、读取及哈希后复核所有权。带严格 `assetId` 的受控登记仍维持原有稳定登记合同。
- 普通生成未传开关，继续保留同字节的新版本。导演台参考原去重规则不变。没有改旧资产标签、`engine` 或 `selfSig`。

## 验证

所有命令的 `TEMP/TMP/TMPDIR` 为工作区 `work/build-cache/ux-d/tmp`。

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `node scripts/test-edit-asset-dedup.mjs`（实现前） | 预期失败：跨地址重复、并发重复、同槽重做重复 3 项；普通生成及错误通道兼容通过 | 1 |
| `node scripts/test-edit-asset-dedup.mjs`（最终） | 10/10 通过：跨地址字节去重、并发、分槽与替换、生成兼容、分组封面/名称刷新、类型区分、新字节封面迁移、跨板同槽隔离、跨板与失败恢复、守卫拒绝 | 0 |
| `node scripts/test-agent-static-registration-durable.mjs`（最终） | 8/8 通过；原受控登记/落盘/冷恢复/解码兼容测试 | 0 |
| `node scripts/test-node-edit-assets-ui.mjs` | 真实宫格切分、真实 collect、真实 AssetLibrary 通过；9 张标签/来源/组槽/画布正确；重做保持原 9 个 ID、9 次文件写入；三主题与 760px 截图，零页面异常/外部请求 | 0 |

新测试 JSON：`asset-dedup/results.json`。最终受控登记测试 JSON 与真实临时文件：`asset-dedup-regression-final/static-registration-durable-EMXfw3/green/`。日志中的「测试读取失败」「受控索引保存失败」来自故意注入的失败用例，断言已通过。

新增界面证据位于 `assets-ui/`：`assets-group-{light,dark,black}.png` 为成组叠卡，`assets-group-open-{light,dark,black}.png` 为九成员展开，`assets-group-open-black-760.png` 为窄窗口。已实际查看浅色和 760px 黑色截图：卡片展示正常，窄窗口组成员区按既有行为滚动。截图使用本地 720×720 几何色块夹具，经过真实 PNG 解码和整数网格裁切；只模拟文件落盘、内存持久化、Eagle 与声音边界，不使用真实用户数据或生成模型，不监听端口。

最后两项回归先观察到双封面与跨板误替换的预期失败，修复后 10/10 通过。最终日志 `asset-dedup/final.log`；按主任务要求这次只重跑该去重回归，没有重复运行受控登记与界面截图。

类型检查由主任务对最终合并状态统一执行，未在本子任务重复运行。
