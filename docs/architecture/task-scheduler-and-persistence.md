# 调度与持久化

`agentRuntime/scheduler.ts` 是有注入端口的实际异步调度器，`store.ts`通过现有persist落 `agent-runtime.json` 的v1键。状态包含 pending/waiting_approval/ready/running/succeeded/failed/canceled/blocked/needs_review。

依赖全部成功才能执行；总并发最多4、每模型默认1，本地Ollama与ComfyUI共用GPU资源键；现有runner再施加全局并发和节点在途锁。同画布运行通过同步锁互斥。每次提交前重新检查输入和审批版本，然后先持久化submitted尝试，成功后才请求后端。

每轮限制调用次数、已知估价总额、总时限、明确失败重试次数；失败退避有上限。未知价格需明确许可，未知、取消、下载失败和无回执不自动重试。估价不是账单，实际费用未知时保持未知。

每次写入串行，先备份有效旧状态，再写主记录，落盘失败不公开新状态。读取失败/未来版本保护原文件，不自动覆盖。重载把submitted改unknown，运行任务转暂停/待核对，撤销授权；不自动恢复远端生成。

ComfyUI在完成元数据与素材准备后、紧贴POST前运行严格submit守卫。服务回执异步写入原attempt.providerJob（冻结host/id/输出范围）；取消晚到也保存回执。重开后由用户点击查询，沿同host/id读取history/queue和原文件；不增加attempt、不重发prompt，配置/输入/模板或运行归属变化拒绝写回。来源、版本、parent/root lineage与正常执行同源。

本机0.37使用单job原子取消；旧服务仅按ID删除自己的排队项，不能取消正在运行的单job时明确报告，不退化成全局interrupt/clear。失败/unknown/待审的新部分资产保存在attempt，任务的outputAssetIds继续指向上一有效版本。供应商接受后但job ID未落盘的窄窗口仍保守unknown，不能恢复旧备份来自动重投。

返工按依赖闭包重置当前状态，保留尝试、旧资产和闭包外成功结果。暂停/接管传播AbortSignal，取消不调度新节点；已提交远端任务可能继续计费，须核对。用户确认未产出后仍需主动返工/执行，不偷偷补跑。
