import { ComfyLaunchButton } from "../../../ui/ComfyLaunchButton";
import { chooseComfyDirectory, chooseComfyLauncher, useComfyRuntime } from "../../../core/comfyRuntime";
import { errMsg } from "../../../core/utils";
/**
 * 设置面板 · ComfyUI 页
 */
import { lazy, Suspense, useRef, useState } from "react";
import { useSettings } from "../../../core/stores/settingsStore";
import { useComfy, useComfyTemplates } from "../../../core/stores/comfyStore";
import { toast, useUi } from "../../../core/stores/uiStore";
import { freeComfyMemory, freeResultText } from "../../../core/services/comfy";
import { importTemplateFilesAuto, packTemplates, saveTextFile } from "../../comfy/templateIO";
import { useComfySync } from "../../../core/stores/comfySyncStore";
import { IcBroom, IcDownload, IcEdit, IcFlow, IcLoading, IcRefresh, IcTrash, IcUpload } from "../../../ui/icons";
import { Switch } from "../../../ui/kit";
import { ComfyModelLibrary } from "../ComfyModelLibrary";
import { SetCard, SetCollapse, SetPage, SetRow } from "../SetUI";

const ComfyBackgroundDrawer = lazy(() => import("../../comfy/ComfyBackgroundDrawer"));

export function ComfyTab() {
  const [monitor, setMonitor] = useState(false);
  const launcher = useComfyRuntime(s=>s.launcher);
  const selecting = useComfyRuntime(s=>s.selecting || s.launching);
  const settings = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  const online = useComfy((s) => s.online);
  const onlineInfo = useComfy((s) => s.onlineInfo);
  const test = useComfy((s) => s.test);
  const templates = useComfyTemplates().filter(t => !t.workflowId);
  const removeTpl = useComfy((s) => s.remove);
  const setTemplateMgr = useUi((s) => s.setTemplateMgr);
  const setComfySyncOpen = useUi((s) => s.setComfySyncOpen);
  const closeSettings = useUi((s) => s.closeSettings);
  const syncSources = useComfySync((s) => s.sources);
  const syncRunning = useComfySync((s) => s.running);
  const syncUntracked = useComfySync((s) => s.workflows.filter((w) => w.status === "untracked").length);
  const [testing, setTesting] = useState(false);
  const [freeing, setFreeing] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const tplFileRef = useRef<HTMLInputElement>(null);

  const exportAllTpl = async () => {
    if (!templates.length) return toast("还没有模板可导出", "err");
    if (await saveTextFile("momo-comfy-templates.json", packTemplates(templates)))
      toast(`已导出全部 ${templates.length} 个模板 ✓`, "ok");
  };

  const onlineBadge = <span className={`set-badge ${online === "ok" ? "ok" : online === "down" ? "warn" : "dim"}`}>{online === "ok" ? `已连接 ${onlineInfo}` : online === "down" ? "未连接" : "未检测"}</span>;
  return (
    <SetPage title="ComfyUI" desc="连接本机或局域网内的 ComfyUI，用工作流模板在画布上直接出图。按 ① → ③ 的顺序配置即可。">
      <SetCard title="① 连接服务" badge={onlineBadge}>
        <SetRow label="服务地址" desc="本机或局域网内 ComfyUI 的访问地址">
          <input className="input sm set-input-wide" value={settings.comfy.host} placeholder="http://127.0.0.1:8188" aria-label="ComfyUI 服务地址"
            onChange={(e) => update("comfy", { ...settings.comfy, host: e.target.value.trim() })} />
          <button
            className="btn sm"
            disabled={testing}
            onClick={async () => {
              setTesting(true);
              const r = await test(settings.comfy.host);
              setTesting(false);
              toast(r.ok ? "ComfyUI 已连接 ✓" : `无法连接 ComfyUI${r.err ? `：${r.err}` : "，请确认已启动"}`, r.ok ? "ok" : "err");
            }}
          >
            {testing ? <IcLoading size={14} /> : null} 测试连接
          </button>
        </SetRow>
        <SetRow label="本机启动" desc={<span className="set-ellipsis" title={launcher}>{launcher || "选择 ComfyUI 文件夹，自动识别绘世启动器、便携版或启动脚本；绑定一次即可"}</span>}>
          <ComfyLaunchButton />
          <button className="btn sm" disabled={selecting} onClick={() => void chooseComfyDirectory().catch(e => toast(errMsg(e), "err"))}>选择目录…</button>
          <button className="btn sm" disabled={selecting} title="无法自动识别时，手动选择启动文件" onClick={() => void chooseComfyLauncher().catch(e => toast(errMsg(e), "err"))}>选择启动文件…</button>
        </SetRow>
        <p className="set-hint">SeedVR2 视频放大使用 output/momo_tmp 保存结果，下载后仍保留，可手动清理该目录。</p>
        <SetRow label="释放显存与内存" desc="卸载全部模型；下次运行会重新加载">
          <button
            className="btn sm"
            disabled={freeing}
            title="立即调用 ComfyUI /free：卸载全部模型、释放显存与 ComfyUI 进程内存缓存"
            onClick={async () => {
              setFreeing(true);
              const r = await freeComfyMemory(settings.comfy.host);
              setFreeing(false);
              toast(freeResultText(r), r.ok ? "ok" : "err");
            }}
          >
            {freeing ? <IcLoading size={13} /> : <IcBroom size={13} />} 立即释放
          </button>
        </SetRow>
      </SetCard>

      <SetCard
        title="② 工作流同步"
        badge={<span className={`set-badge ${syncRunning ? "ok" : "dim"}`}>{syncRunning ? `运行中 · ${syncSources.length} 个来源` : "未运行"}</span>}
        help={<>配置一次 ComfyUI 工作流目录后：在 ComfyUI 里新建、保存、改名或删除工作流，MOMO 会自动同步；完整工作流（布局、分组、子图）原样入库，不再需要手工导出导入。<br /><br />同步目录只读，可直接放到画布使用；需要调整节点或参数定义时，先导入为独立模板，修改不影响源文件。同步中心入口也在顶部工具栏（工作流图标）。</>}
      >
        <SetRow label="启用无感同步" desc="关闭后回到手工导入方式，已同步的数据不受影响">
          <Switch
            label="启用无感同步"
            on={settings.comfy.syncV2Enabled !== false}
            onChange={(v) => {
              update("comfy", { ...settings.comfy, syncV2Enabled: v });
              void import("../../../core/comfySync/engine").then((m) => (v ? m.startEngine() : m.stopEngine()));
            }}
          />
        </SetRow>
        <SetRow label="同步中心" desc={syncUntracked ? `有 ${syncUntracked} 套工作流等待转换` : "查看来源、同步状态与冲突"}>
          <button className="btn sm" onClick={() => { closeSettings(); setComfySyncOpen(true); }}>
            <IcRefresh size={14} /> 打开同步中心
          </button>
        </SetRow>
      </SetCard>

      <SetCard
        title="③ 工作流模板"
        badge={<span className="set-badge dim">{templates.length} 个</span>}
        help="模板管理器支持选文件、直接拖入或 Ctrl+V 粘贴 ComfyUI「API 格式」工作流 JSON，勾选要暴露的输入、参数、输出后保存为模板；画布的 ComfyUI 节点上即可直接改参数并运行。"
        actions={<>
          <button className="btn sm" title="选择多个 JSON（API 工作流 / 模板 / 模板包）一次性导入" onClick={() => tplFileRef.current?.click()}><IcUpload size={14} /> 批量导入</button>
          <button className="btn sm" title="把全部模板导出为一个模板包 JSON，可在其他设备导入恢复" onClick={() => void exportAllTpl()}><IcDownload size={14} /> 全部导出</button>
          <button className="btn sm primary" onClick={() => setTemplateMgr(true)}><IcFlow size={14} /> 打开模板管理器</button>
        </>}
      >
        {templates.length ? (
          templates.map((t) => (
            <div key={t.id} className="tpl-row">
              <span className="tpl-ic"><IcFlow size={16} /></span>
              <div className="tn">
                <b>{t.name}</b>
                <span>{Object.keys(t.workflow).length} 个节点 · 暴露 {t.params.length} 个参数</span>
              </div>
              <button className="icon-btn" title="编辑模板（参数/输入输出）" onClick={() => setTemplateMgr(true, t.id)}>
                <IcEdit size={16} />
              </button>
              <button
                className="icon-btn"
                title="导出该模板（含参数配置，可再导入）"
                onClick={() => void saveTextFile(`${t.name}.momo-tpl.json`, packTemplates([t])).then((ok) => ok && toast(`模板「${t.name}」已导出 ✓`, "ok"))}
              >
                <IcDownload size={16} />
              </button>
              <button
                className={`icon-btn danger ${confirmDel === t.id ? "confirm" : ""}`}
                title={confirmDel === t.id ? "再点一次确认删除" : "删除模板"}
                onClick={() => {
                  if (confirmDel === t.id) {
                    removeTpl(t.id);
                    setConfirmDel(null);
                  } else setConfirmDel(t.id);
                }}
              >
                <IcTrash size={16} />
              </button>
            </div>
          ))
        ) : (
          <p className="set-hint">还没有模板。点右上角“打开模板管理器”导入，或“批量导入”工作流和模板包 JSON。</p>
        )}
        <input
          ref={tplFileRef}
          type="file"
          accept=".json,application/json"
          multiple
          hidden
          onChange={(e) => {
            const files = e.target.files;
            if (files?.length)
              void importTemplateFilesAuto(files).then(({ saved, errs }) => {
                if (saved) toast(`批量导入完成：${saved} 个模板 ✓`, "ok");
                if (errs.length) toast(`${errs.length} 个文件失败：${errs[0]}`, "err");
              });
            e.target.value = "";
          }}
        />
      </SetCard>

      <ComfyModelLibrary />

      <SetCard title="ComfyUI 后台监控">
        <SetRow label="后台引擎">
          <button className="btn sm" aria-expanded={monitor} onClick={() => setMonitor(!monitor)}>
            {monitor ? "收起后台监控" : "展开后台监控"}
          </button>
          <button className="btn sm" onClick={() => useUi.getState().openSettings("runtimeCenter")}>本地引擎与环境</button>
        </SetRow>
        {monitor && <Suspense fallback={<p className="set-hint">正在加载后台监控…</p>}><ComfyBackgroundDrawer /></Suspense>}
      </SetCard>

      <SetCollapse title="高级" hint="离线往返编辑目录">
        <div className="set-card">
          <SetRow
            label="工作流目录（往返编辑）"
            desc="通常不需要：模板默认通过 ComfyUI 接口推送"
            help="模板的「⬆」按钮默认走 ComfyUI 自身接口直接推送到工作流库。只有不配服务地址（离线或旧版 ComfyUI）时，才用这个目录以本地文件方式兜底。"
            stack
          >
            <input
              className="input sm set-input-grow"
              aria-label="工作流目录（往返编辑）"
              value={settings.comfy.workflowDir ?? ""}
              placeholder="ComfyUI 的用户工作流目录，如 G:\ComfyUI\ComfyUI\user\default\workflows"
              onChange={(e) => update("comfy", { ...settings.comfy, workflowDir: e.target.value })}
            />
            <button
              className="btn sm"
              onClick={async () => {
                try {
                  const { open } = await import("@tauri-apps/plugin-dialog");
                  const picked = await open({ directory: true, title: "选择 ComfyUI 的用户工作流目录（通常在 …/ComfyUI/user/default/workflows）" });
                  if (picked && typeof picked === "string") update("comfy", { ...settings.comfy, workflowDir: picked });
                } catch {
                  toast("当前环境不支持选择目录，可直接粘贴路径", "info");
                }
              }}
            >
              选择…
            </button>
          </SetRow>
        </div>
      </SetCollapse>
    </SetPage>
  );
}
