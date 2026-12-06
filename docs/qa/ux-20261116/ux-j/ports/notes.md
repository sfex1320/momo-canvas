# ux-j：端口、证据与工作区路径审计

## 根因与改动

- scripts/test-multiselect-ui.mjs：测试过期。1512 在启动前被旧 ux-a 范围1700–1719拒绝，修前退出码1。保留缺省1705，仅验证合法端口整数；继承TEMP，Vite缓存落入其multiselect-ui子目录。此测试只有一个Vite server，无嵌套驱动或第二端口。
- scripts/test-background-smooth-real.mjs：测试环境硬编码。证据改走MOMO_QA_EVIDENCE；输入改为工作区相对work/build-cache/yang-bg/raw，可通过MOMO_QA_REAL_INPUT指定；缺省1791属于Windows保留段，改2029；缓存继承TEMP。图片算法与断言未改。
- scripts/test-node-edit-assets-ui.mjs：已支持端口和证据环境变量，但原来覆盖外层TEMP；现在继承外层TEMP、其中建立assets-ui子目录。测试用route.fulfill，无真实监听。

## 审计范围

已检查test-multiselect-ui、test-ux-a-multi-actions、test-ux-a-multi-runtime、test-ux-b-video-audio、test-ux-f-take-details、test-ux-f-empty-projects、test-ux-f-director-recipes、test-ux-f-walkthrough、test-node-edit-assets-ui、test-background-smooth-real。
其他非walkthrough项没有嵌套驱动、端口范围断言或绝对worktree路径；产出文件的项均已使用MOMO_QA_EVIDENCE。multi-runtime中的G:/chosen、G:/one-folder及empty-projects的G:/project为内存替身数据，不访问真实路径。walkthrough原缺省1800在Windows保留段，已通知该文件负责代理，本代理未修改。C盘Playwright/ffmpeg默认位置为既有只读工具路径，不是构建或证据写入。

## 验证结果

所有运行TEMP/TMP/TMPDIR显式为G:/Project/momo-wt/ux-j/work/build-cache/ux-j/tmp。

| 命令/设置 | 结果 | 退出码 | 证据 |
| --- | --- | --- | --- |
| 修前MOMO_QA_PORT=1512 node scripts/test-multiselect-ui.mjs | 复现端口范围断言 | 1 | before.log |
| 缺省端口node scripts/test-multiselect-ui.mjs | 20项通过，19图，port=1705，无页面错误/外部请求 | 0 | default.log、default/results.json |
| MOMO_QA_PORT=1512 node scripts/test-multiselect-ui.mjs | 20项通过，19图，port=1512，无页面错误/外部请求 | 0 | 1512.log、1512/results.json |
| MOMO_QA_PORT=2028 node scripts/test-node-edit-assets-ui.mjs | 九宫格收录、内容去重、稳定ID、三主题、760px窄窗通过 | 0 | node-edit-assets-ui.log、node-edit-assets-ui/results.json |
| node --check scripts/test-multiselect-ui.mjs | 语法通过 | 0 | 已执行 |
| node --check scripts/test-background-smooth-real.mjs | 语法通过 | 0 | 已执行 |
| node --check scripts/test-node-edit-assets-ui.mjs | 语法通过 | 0 | 已执行 |

test-background-smooth-real未执行真实图片处理：本工作区缺work/build-cache/yang-bg/raw真实夹具，按约束不跨工作区读取用户真实素材。仅验证语法与路径，未宣称图片验收通过。

## 截图与兼容

多选三主题和窄窗：default/*.png及1512/*.png。资产库三主题和760px窄窗：node-edit-assets-ui/*.png。均为测试脚本修复，产品界面、旧节点及兼容读取没有变化。未启动用户软件、未提交或推送。
