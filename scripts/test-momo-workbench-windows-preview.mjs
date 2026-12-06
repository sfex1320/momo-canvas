import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? "C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules", "playwright"));
const profile = resolve("work/build-cache/momo-workbench/native-qa", `verify-${randomUUID()}`);
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? "work/agent-runs/momo-workbench");
await mkdir(evidence, { recursive: true });
const cdp = "http://127.0.0.1:14647";
let child, browser, page, finished, runtimePid;
let output = "";

async function start() {
  child = spawn(process.execPath, ["scripts/dev-momo-workbench-windows.mjs", "--verify"], { windowsHide: true,
    env: { ...process.env, MOMO_WORKBENCH_VERIFY_PROFILE: basename(profile) } });
  finished = new Promise((done, fail) => {
    child.once("error", fail);
    child.once("exit", code => code === 0 ? done() : fail(Error(`试验版退出 ${code}\n${output}`)));
  });
  void finished.catch(() => {});
  for (const pipe of [child.stdout, child.stderr]) pipe.on("data", chunk => { output += chunk; });
  const deadline = Date.now() + 90_000;
  while (true) {
    assert.equal(child.exitCode, null, output);
    const pid = /PID (\d+)/.exec(output);
    if (pid && (await fetch(cdp + "/json/version", { signal: AbortSignal.timeout(500) }).catch(() => null))?.ok) {
      runtimePid = Number(pid[1]);
      break;
    }
    if (Date.now() > deadline) throw Error(`无法连接原生窗口\n${output}`);
    await delay(200);
  }
  browser = await chromium.connectOverCDP(cdp, { timeout: 90_000 });
  page = browser.contexts()[0].pages()[0];
  await page.waitForURL("http://127.0.0.1:14649/**", { timeout: 120_000 });
  await page.getByRole("button", { name: "打开海报样例", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("plugin:app|identifier")), "site.jinpengi.momo.workbench.qa");
}

async function desktopSave(cancel = false) {
  const command = `
    $ErrorActionPreference = 'Stop'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    Add-Type -TypeDefinition @'
    using System;
    using System.Runtime.InteropServices;
    public static class VerifySaveDialog {
      [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
      [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, UIntPtr parameter, IntPtr control);
    }
'@
    $app = Get-Process -Id ([int]$env:MOMO_VERIFY_PID) -ErrorAction Stop
    if ($app.MainWindowTitle -ne 'MOMO 全能工作台 · 试验版') { throw 'Unexpected native window' }
    $element = [Windows.Automation.AutomationElement]
    $root = $element::FromHandle($app.MainWindowHandle)
    $scope = [Windows.Automation.TreeScope]::Descendants
    $dialogClass = [Windows.Automation.PropertyCondition]::new($element::ClassNameProperty,'#32770')
    $buttonId = if ($env:MOMO_VERIFY_CANCEL -eq '1') { '2' } else { '1' }
    $owned = [Windows.Automation.PropertyCondition]::new($element::ProcessIdProperty,$app.Id)
    $until = [DateTime]::UtcNow.AddSeconds(45)
    do {
      $top = $element::RootElement.FindAll([Windows.Automation.TreeScope]::Children,$owned)
      $dialogs = @($root.FindAll($scope,$dialogClass)) + @($top | Where-Object { $_.Current.ClassName -eq '#32770' })
      foreach ($dialog in $dialogs) {
        $title = $dialog.Current.Name
        if ($dialog.Current.ProcessId -ne $app.Id -or $title -notin '另存为','Save As') { continue }
        $window = [IntPtr]$dialog.Current.NativeWindowHandle
        $button = [VerifySaveDialog]::GetDlgItem($window,[int]$buttonId)
        if ($button -eq [IntPtr]::Zero) { continue }
        if (![VerifySaveDialog]::PostMessage($window,0x111,[UIntPtr]::new([uint32]$buttonId),$button)) { throw 'Failed to invoke the native save control' }
        Write-Output ('Native dialog: ' + $title)
        exit 0
      }
      Start-Sleep -Milliseconds 150
    } while ([DateTime]::UtcNow -lt $until)
    throw 'Native save action was unavailable'
  `;
  const script = join(profile, "tmp", "save-dialog.ps1");
  await writeFile(script, "\uFEFF" + command);
  const { stdout } = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", script], {
    windowsHide: true, timeout: 55_000,
    env: { ...process.env, MOMO_VERIFY_PID: String(runtimePid), MOMO_VERIFY_CANCEL: cancel ? "1" : "0" },
  }).catch(error => { throw Error(`系统保存对话框操作失败\n${error.stderr || error.message}`); });
  assert.match(stdout, /Native dialog:/);
  return stdout.trim();
}

const exportDir = join(profile, "exports");
async function readExport(extension) {
  for (let i = 0; i < 50; i++) {
    const files = (await readdir(exportDir)).filter(name => name.endsWith(extension));
    assert.ok(files.length < 2, `意外生成了多份 ${extension} 文件`);
    if (files.length) {
      const path = join(exportDir, files[0]);
      const bytes = await readFile(path);
      if (bytes.length) return { path, bytes };
    }
    await delay(100);
  }
  throw Error(`本机保存框关闭后未在 ${exportDir} 找到 ${extension} 文件`);
}

const button = name => page.getByRole("button", { name, exact: true });
const openProject = () => button("打开海报样例").click();
const prompt = () => page.locator(".react-flow__node-prompt .at-edit");
const close = async () => {
  await page.locator("button.close[title='关闭']").click({ noWaitAfter: true }).catch(error => {
    if (!page.isClosed()) throw error;
  });
  const limit = new Promise((_, reject) => setTimeout(() => reject(Error("试验窗口关闭后进程仍在运行")), 9000).unref());
  await Promise.race([finished, limit]);
  await browser.close().catch(() => {});
  browser = null;
};

try {
  await start();
  await openProject();
  const text = "北屿海报 · 关窗口前保存最后一次修改";
  await prompt().fill(text);
  const previousPid = runtimePid;
  await close();
  const raw = await readFile(join(profile, "boards.json"), "utf8");
  const board = JSON.parse(raw.replace(/^\uFEFF/, "")).v1;
  assert.equal(board.boards[board.activeId].nodes.find(node => node.type === "prompt").data.text, text, "关窗口前最后一次编辑必须已保存");
  output = "";
  await start();
  assert.notEqual(runtimePid, previousPid);
  await openProject();
  assert.equal(await prompt().innerText(), text);

  const image = page.locator(".react-flow__node-imageGen");
  await image.locator(".image-result-preview").click({ position: { x: 60, y: 50 } });
  await page.locator(".gen-panel:visible .model-picker").filter({ hasText: "测试生图" }).waitFor();
  const save = () => image.getByTitle("保存到本地", { exact: true }).click();
  await save();
  const cancel = await desktopSave(true);
  assert.deepEqual(await readdir(exportDir), []);
  await save();
  const saveSvg = await desktopSave();
  const svg = await readExport(".svg");
  assert.match(svg.bytes.toString(), /<svg[\s>]/);
  await button("结果").click();
  await button("对比版本 2").click();
  await button("采用版本 2").click();
  // 标题容器会伸到画布裁剪区外，右击可见的左侧标题文字。
  await page.getByText("图层组 · 2 层", { exact: true }).click({ button: "right", position: { x: 8, y: 8 } });
  await button("导出分层 PSD").click();
  const savePsd = await desktopSave();
  const psd = await readExport(".psd");
  const { readPsd } = require("ag-psd");
  const { children: layers, width, height } = readPsd(psd.bytes, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  assert.deepEqual([width, height], [600, 720]);
  assert.deepEqual(layers.map(layer => layer.name), ["北屿 · 暖色", "北屿 · 青色"]);
  await button("预览当前成品 2").waitFor();

  await page.screenshot({ path: join(evidence, "usable-windows-preview.png"), animations: "disabled" });
  await button("关闭结果区").click();
  await page.locator(".react-flow__node-imageGen .image-result-preview").click({ position: { x: 60, y: 50 } });
  await page.locator(".gen-panel:visible .gd-send").click();
  await page.locator(".react-flow__node-imageGen").getByText("测试", { exact: true }).waitFor({ timeout: 45_000 });
  let receipt;
  for (let attempt = 0; attempt < 100; attempt++) {
    receipt = await page.evaluate(async () => {
      const { useBoard } = await import("/src/core/stores/boardStore.ts");
      return useBoard.getState().nodes.find(node => node.type === "imageGen")?.data.workbenchDelivery;
    });
    if (receipt?.delivered) break;
    await delay(150);
  }
  assert.equal(receipt?.delivered, true, "测试成品必须完成落盘入库");
  const assets = JSON.parse((await readFile(join(profile, "assets.json"), "utf8")).replace(/^\uFEFF/, "")).v1.items;
  const generatedCount = assets.filter(asset => asset.testModel && asset.groupId === receipt.id).length;
  assert.equal(generatedCount, 2);
  await close();

  const result = { previousPid, reopenedPid: runtimePid, profile, nativeDialogs: [cancel, saveSvg, savePsd], svg: svg.path, psd: psd.path,
    layers: layers.map(layer => layer.name), adoptedVersion: 2, editSavedThroughClose: true, reopenedSameProject: true, generatedAndStored: generatedCount };
  await writeFile(join(evidence, "usable-windows-result.json"), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(output);
  throw error;
} finally {
  if (browser && !page?.isClosed()) await page?.evaluate(() => window.__TAURI_INTERNALS__.invoke("plugin:window|close", { label: "main" })).catch(() => {});
  await browser?.close().catch(() => {});
  if (child?.exitCode === null) await Promise.race([finished.catch(() => {}), delay(3000)]);
  if (child?.exitCode === null) child.kill();
}
