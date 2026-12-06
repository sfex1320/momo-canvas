/**
 * 设置面板 · 关于与更新页
 */
import { lazy, Suspense, useEffect, useState } from "react";
import { errMsg, isTauri } from "../../../core/utils";
import { toast, useUi } from "../../../core/stores/uiStore";
import { checkUpdate, currentVersion, isPortable, GH_REPO, type UpdateInfo } from "../../../core/services/updater";
import { IcFolder, IcLoading, IcLogo, IcRefresh } from "../../../ui/icons";
import { SetCard, SetPage, SetRow } from "../SetUI";

let DeveloperMockCard: ReturnType<typeof lazy> | undefined;
if (import.meta.env?.DEV) DeveloperMockCard = lazy(() => import('../DeveloperMockCard'));

const MODE_LABEL = { web: "浏览器预览", portable: "便携版", installed: "安装版" } as const;
const MODE_HINT = { web: "预览模式不能检查更新", portable: "更新时下载 zip 自动替换", installed: "更新时自动下载安装" } as const;

export function AboutTab() {
  const [ver, setVer] = useState("…");
  const [mode, setMode] = useState<"installed" | "portable" | "web">("web");
  const [dataDir, setDataDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [found, setFound] = useState<Extract<UpdateInfo, { kind: "installed" | "portable" }> | null>(null);

  useEffect(() => {
    void currentVersion().then(setVer);
    if (isTauri) {
      void isPortable().then((p) => setMode(p ? "portable" : "installed"));
      void import("@tauri-apps/api/path").then((m) => m.appDataDir()).then(setDataDir).catch(() => undefined);
    }
  }, []);

  const doCheck = async () => {
    setBusy(true);
    setStatus("正在检查更新…");
    setFound(null);
    try {
      const info = await checkUpdate();
      if (info.kind === "none") setStatus(`已是最新版本（v${info.current}）`);
      else {
        setFound(info);
        setStatus("");
      }
    } catch (e) {
      setStatus(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const doApply = async () => {
    if (!found) return;
    setBusy(true);
    try {
      await found.apply((m) => setStatus(m));
    } catch (e) {
      setStatus(`更新失败：${errMsg(e)}`);
      setBusy(false);
    }
  };

  const openDataDir = async () => {
    try {
      const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
      await revealItemInDir(dataDir);
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };

  return (
    <SetPage title="关于与更新" desc="版本信息、一键更新与数据存放位置。">
      <section className="about-card">
        <IcLogo size={40} />
        <div className="about-copy">
          <b>MOMO 智能画布</b>
          <span>v{ver} · {MODE_LABEL[mode]} · {MODE_HINT[mode]}</span>
        </div>
        <button className="btn primary" disabled={busy || !isTauri} onClick={() => void doCheck()}>
          {busy ? <IcLoading size={15} /> : <IcRefresh size={14} />} 检查更新
        </button>
      </section>
      {status ? <p className="set-hint about-status" role="status">{status}</p> : null}
      {found ? (
        <section className="about-update">
          <b>发现新版本 v{found.version}</b>
          {found.notes ? <pre className="about-notes">{found.notes}</pre> : null}
          <button className="btn primary" disabled={busy} onClick={() => void doApply()}>
            {busy ? <IcLoading size={15} /> : null}
            {found.kind === "portable" ? "下载并替换（应用将自动重启）" : "下载并安装（应用将自动重启）"}
          </button>
        </section>
      ) : null}

      {DeveloperMockCard ? <Suspense fallback={null}><DeveloperMockCard /></Suspense> : null}

      <SetCard title="新手引导">
        <SetRow label="生成服务" desc="检测连接并选择默认对话、绘画服务">
          <button className="btn sm" onClick={() => useUi.getState().openOnboarding()}><IcRefresh size={13} /> 重新打开新手引导</button>
        </SetRow>
      </SetCard>

      <SetCard
        title="数据与隐私"
        help={<>把安装包或便携包分发给别人时，对方拿到的是全新空白配置，不会带上你的 API Key、画布和资产。</>}
      >
        <SetRow label="保存位置" desc="配置（含 API Key）、画布、资产与模板只保存在本机，不随安装包分发，也不上传服务器">
          <span className="set-badge ok">仅本机</span>
        </SetRow>
        {dataDir ? (
          <SetRow label="数据目录" desc={<code className="set-path" title={dataDir}>{dataDir}</code>}>
            <button className="btn sm" onClick={() => void openDataDir()}>
              <IcFolder size={13} /> 打开
            </button>
          </SetRow>
        ) : null}
        <SetRow label="更新源" desc="GitHub Releases：发布新版本后，在上方一键升级">
          <code className="set-path">{GH_REPO}</code>
        </SetRow>
      </SetCard>
    </SetPage>
  );
}
