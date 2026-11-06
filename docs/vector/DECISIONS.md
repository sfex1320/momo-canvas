# 矢量重建取舍与依赖

## 2026-10-21：优先验证Inkvec，旧VTracer保留

Inkvec官方源码锁定v0.3.1 / 063398552190e9e8a1077338d6cbc4e902c387ed，Apache-2.0；直接和间接依赖清单随官方THIRD_PARTY.md保留。普通CLI无默认模型feature，本次不下载恢复/超分权重，不使用Python/GPU作为基础依赖。本机rustc/cargo1.95满足其Rust≥1.89要求。

实际执行：`cargo build --release --locked -p inkvec-cli --no-default-features`，Windows本机成功（3m16s），不是仅下载成功。构建来源为官方HTTPS Git仓库与固定tag解引用，Cargo.lock固定；自编译二进制SHA256：`5f40fce9eb71e9a40f82a421918812a930384ebf6bf22bcbb8a66e6f165738bf`，仅自算追溯值，不冒称官方发布者校验。CLI help已保存。

本轮保真参数：quality，max-dim0，no-unblock，no-soft-intake，restore/sr off，native-alpha，no-harmonize，no-detect-strokes，min-area0，不启用minify/editability。该配置仍可能包含上游symmetry过程，必须用有意不对称样本验证，不宣称完全关闭对称处理。

先验CLI只用于VEC-02/03闭环，不能当VEC-06共享边界保护完成。高级编辑必须持有真实PlanarMap/区域关系并实际约束重拟合；只解析输出SVG不能自证邻接正确。未验证严格源尺度距离、色差和拓扑时只能NEEDS_REVIEW，不将旧全图评分改称flat_strict_v1通过。

备选仅保留已有MOMO VTracer0.6.5完整管线，不下载额外候选。LIVE/DiffVG保持VEC-11可选，不拖延无GPU的基础能力。

## build12：文字边界、Alpha正式修复与研究拒收

专业质量未通过：正式 quality-keypoint-refined-v1/refined-report.json 仍15REVIEW/9FAIL/0PASS。低Alpha v2已合入，保留旧版72像素丢失负例；不因此消除其它AA/透明叠加缺陷。4MP/7.93MP简单弱Alpha压力实测约2.586s/227MiB、3.797s/445MiB，不是最坏界；另一真实4MP复杂孔洞26.408s并实际取消回收。仅本机Ryzen3900X、4线程；其它GPU NOT_TESTED，不估算P95。

飘带W-only两轮候选改善尖端，但独立原折线负例在tolerance=.05仍移动约.79593px，违反源测量约束；另有全局预算前置回归风险及1项黄金相等断言失败。**拒绝合入**，正式helper e44f不变，候选/失败/独立报告保留quality-ribbon-{fix,negative}-v1，不更新黄金来过门槛。

alpha-visible-boundary-v1是另名数值探针：旧37/41px色域误差受透明叠加最近色分类失配影响；8x可见Alpha外轮廓P95+采样补偿.3018px，max为.6768/.5518px。该探针明确填孔只为量外轮廓，未删除原孔证据：高Alpha级集4x/8x有2/9个单像素孔点，两个源Alpha1边缘像素丢失；22498个3×3同RGBA内部未丢失，源0新增0。原旧FAIL/阈值/算法未修改，不能凭新外轮廓统计宣布透明拓扑PASS。

CDR live中文真实条纹FAIL保留；build12在COM前拒绝并要求独立outline，不偷偷替换工程文字。outline CDR真实显示/F10的40节点/移动/两次undo通过。AI新图文截图持续起始页，GUI字形/编辑未确认；仅API生成不计视觉通过。客户文化墙/IP、美陈、ICC/CMYK/印刷、完整复杂背景文字/特殊排版与全新离线机仍未验收。不触发新增购买/公开发布/系统驱动或全局环境修改。

最终本地包：`W/deliverables/MOMO-Vector-QA-build12-final-20261021.zip`，141294116B，SHA256 `a2cf76e81e89a2fae4bf27c050e9aa7f90ad098eea20ca844512ef912e205325`；25文件+清单，全zip内容哈希/CRC逐项核验。exe SHA `68cb1294c76da6eea85bb0aa8cc8ed1ceddae8a1dae9d470fefbda888d8a983d`；正式worker SHA `e44f0415813d233954283a87b80c202c4e1c150b1118a4dca2d2788b84fd488c`。早期build12 zip保留为被说明书修订替代的历史，不是最终包。

核心几何及已确认字体的原生文字合成本身无Python；新稿UI字体枚举和OCR仍调用已有poster Python环境。当前机器已复用并校验既有缓存，隔离profile runtime/models是junction、tasks独立；未将Python/字体随包分发，不能宣称全新机器OCR即用。依赖来源/revision/许可见tools/vector、vector/runtime.json、worker-runtime.json及66依赖notices；本机构建SHA不是发布者签名。模型provenance见W/vec10-poster-provenance.json。

## P12x-W6：结构化部件的视觉模型来源

保留本地识别与几何分块；只有用户在部件来源中显式选择「视觉模型」后才外发识图图片。使用现有已配置的对话模型、视觉能力检查及预算闸，上传最长边不超过1024的JPEG副本；失败明确报错，不切换服务或几何回退。视觉框只投票，颜色连通面决定最终边界，名称原样保留并使用纯几何层序。候选记录模型名、配置及RLE来源。structureAnalysis.ts 的本机限制保持不变。验收与局限见 docs/qa/vector-structured-p12/vparts/README.md。
