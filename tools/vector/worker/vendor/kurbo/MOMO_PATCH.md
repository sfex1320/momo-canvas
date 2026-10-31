# MOMO 本地补丁：kurbo 0.13.1 cubic 弧长工作量预算与作用域内数值拒绝

## 来源与许可

- 上游：kurbo 0.13.1（<https://github.com/linebender/kurbo>，许可证 **Apache-2.0 OR MIT**，见同目录 `LICENSE-APACHE` / `LICENSE-MIT`）。
- 本目录由根端从本地 Cargo 缓存（crates.io 副本）复制；除下列文件外，全部文件与上游逐字节一致（已用 `diff -ru` 对缓存 pristine 副本核验）。

## 改动路径（真实范围，仅此 5 项）

| 路径 | 改动 |
| --- | --- |
| `Cargo.toml` | `[features]` 仅新增一项：`momo-work-budget = ["std"]`（根端 worker 显式启用）。 |
| `src/momo_arclen_budget.rs` | **新增**：`with_cubic_arclen_budget` / `CubicArclenBudgetExceeded`、线程局部预算计数、私有零尺寸 payload、RAII 还原、cfg(test) 测试（9 项）。 |
| `src/cubicbez.rs` | `arclen_rec` 入口新增 2 行：`#[cfg(feature = "momo-work-budget")] crate::momo_arclen_budget::tick();` 。 |
| `src/common.rs` | 活跃MOMO scope内，在原ITP运算前拒绝非有限/非法输入、不支持的nmax位移、非内部进展点和非有限残差；支持范围内原运算逐位保持。 |
| `src/lib.rs` | 新增模块声明与 `#[doc(hidden)]` 重导出，均带 `#[cfg(feature = "momo-work-budget")]`。 |

## 语义

- `with_cubic_arclen_budget(max_visits, operation)` 在本线程启用按 `arclen_rec` **进入次数**计量的工作量预算，覆盖 `arclen` 与 `inv_arclen` 触发的全部递归（两者都汇入 `arclen_rec`）。**预算是递归访问次数上限，不是整图墙钟时限保证**；`max_visits` 由调用方按机型标定。
- 每次进入 `arclen_rec` 首先 `tick`：无激活预算时为空操作；预算耗尽（第 `max_visits+1` 次进入）以**模块私有零尺寸 payload** `resume_unwind`（不触发 panic hook、不改全局 hook），由本 scope 的 `catch_unwind` 识别并返回 `Err(CubicArclenBudgetExceeded)`。
- 公开错误 `CubicArclenBudgetExceeded` 与内部 payload 完全分离，外部无法构造/伪造该 payload。
- 其它 panic（含 `panic_any` 外部取消）一律以原 payload `resume_unwind` 重抛。
- RAII 守卫在**正常返回、预算耗尽、真正 panic、嵌套拒绝**各路径都把线程局部预算还原为进入前状态；scope 结束后不改变同线程普通调用的数值语义；启用 feature 时入口仍有一次 TLS 检查。
- **嵌套 scope 明确拒绝**：先检查是否已有激活预算，**未触碰 TLS 即 panic**（不会先安装新预算再拒绝，外层预算与 panic hook 观察都不受影响）；外层 scope 的 catch 不吞该拒绝 panic，继续传播给调用方。
- **一整个 fit 共享同一预算**：预算只在显式 scope 内累计、跨同一 scope 内全部 arclen/inv_arclen 调用，不每次 arclen 重置。

## 约束与边界

- **显式 feature 门控**：模块、重导出、tick 调用均以 `cfg(feature = "momo-work-budget")` 统一门控（`momo-work-budget = ["std"]`）。未启用该 feature 时：`std` 构建与上游完全一致（含 `panic = "abort"`），`no_std`（`--no-default-features --features libm`）也与上游一致，补丁完全不参与编译。
- **panic 策略**：`cfg(all(feature = "momo-work-budget", panic = "abort"))` 下 `compile_error!`——该组合下预算耗尽会 abort 进程而不是返回错误，不允许静默失效；`cfg(panic)` 已在 rustc 1.95 stable 验证可用。
- **支持范围内数值保持**：原浮点表达式、运算顺序、递归结构和depth cap不变，正常scoped/unscoped逐位一致。活跃MOMO scope新增ITP拒绝合同：epsilon不支持64位缩放、非法/非有限输入、无浮点进展或非有限残差，返回同一私有受控拒绝；scope外不参与。原ITP文档规定epsilon > 2^-63×区间宽度，本补丁没有扩展这个公共合同。
- **实际Image触发**：极小epsilon导致nmax=74，原1u64位移溢出；另有sqrt2在相邻浮点数停滞。未把真实panic全部吞掉：非私有payload原样传播，候选由worker有限重试/递归细分。
- **不防内部吞 panic**：若 `operation` 用户代码自行 `catch_unwind` 并吞掉预算耗尽的 unwind，scope 会照常返回 `Ok`——payload 类型外部不可构造，但无法阻止用户代码忽略它；这是 panic 信令机制的固有边界。

## 测试（`src/momo_arclen_budget.rs` 内 `#[cfg(test)] mod tests`，9 项）

- `budget_zero_and_one_return_from_deep_arclen`：预算 0/1/1000 在深递归（`accuracy = 0.0` 顶到 depth=20 满树）下快速返回 `Err`。
- `generous_budget_arclen_and_inv_arclen_match_unscoped_bitwise`：足额预算下 `arclen`/`inv_arclen` 与 unscoped `to_bits` 逐位一致。
- `fit_to_bezpath_under_budget_matches_unscoped`：合成拟合源（非客户数据）下 `fit_to_bezpath` scoped/unscoped 逐值一致（PathEl 结构断言保留）。
- `real_panic_propagates_and_tls_is_restored`：普通字符串 panic 原 payload 传播 + TLS 恢复。
- `custom_panic_any_payload_passes_through_untouched`：`panic_any` 自定义类型原型与内容原样穿透（模拟外部取消）+ TLS 恢复。
- `adjacent_scopes_do_not_pollute_each_other`：共线直线（每次 arclen 确定性 1 次进入）同 scope 预算 1：第一次成功、第二次 `Err`，精确证明按次累计收费；scope 外普通调用不受影响；相邻 scope 互不污染。
- `budgets_are_thread_local`：线程间预算隔离（join 后取内层 `Result`）。
- `nested_scope_is_rejected_explicitly`：嵌套先拒绝、inner closure 不运行、外层预算 RAII 还原。
- `synthetic_non_finite_curve_is_contained_by_budget`：**合成**退化/非有限曲线仅验证工作量防护，不代表客户图复现（未使用、未复制任何客户点）。

## 集成注意（根端）

- worker 已在 Cargo 依赖上显式启用 `momo-work-budget`；在最外层 `fit_to_bezpath` / 弧长批处理外包一层 `with_cubic_arclen_budget`，按机型标定 `max_visits`；耗尽时按 `CubicArclenBudgetExceeded` 走降级/报错路径。
- 运行测试：`cargo test -p kurbo --features momo-work-budget momo_arclen_budget`（或 worker 统一测试入口）。未启用 feature 的构建中本补丁不可见、不影响任何现有测试。

根端复核修正：嵌套拒绝先于 RAII 守卫创建，避免拒绝期间外层 panic hook 已扣费状态被错误还原。全部补丁测试须以根端实际日志为准。

2026-10-21独立验证：产品ITP回归5/5；从实际函数原样提取的normal15组逐位、13类坏输入、n63/n64、浮点不进展、真实panic与TLS恢复已实测。证据在项目work/agent-runs/20261021-vector-path-quality/itp-review；未重跑完整no_std/libm矩阵，未以此声称图像质量通过。
