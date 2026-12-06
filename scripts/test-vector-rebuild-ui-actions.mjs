#!/usr/bin/env node
/**
 * 矢量面板独立动作回归：随机127.0.0.1端口、esbuild内存bundle、实际Editor不传fixture。
 * 仅隔离core/boardStore/uiStore/utils宿主边界，保留真实React/控件/CSS/DOM/指针行为。
 * 核心合同双不是真引擎；此脚本不能作为原生GUI或真实引擎全链验收。
 */
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import fs from "node:fs/promises";
import {existsSync} from "node:fs";
import path from "node:path";
import http from "node:http";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const evidenceDir=process.env.VECTOR_REBUILD_EVIDENCE_DIR||path.join(root,"work/agent-runs/20261021-vector-rebuild");
const runtime="C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules";
const chrome=process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe";
const req=createRequire(path.join(root,"package.json"));
const {build}=createRequire(req.resolve("vite/package.json"))("esbuild");
const {chromium}=createRequire(path.join(runtime,"placeholder.js"))("playwright");
assert.ok(existsSync(chrome),`Chrome不存在：${chrome}`);
const rows=[];
const defer=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
const normalize=value=>value.replaceAll("\\","/");
const mocks={
  // P18：本用例保留原范围，新文字宿主独立隔离；启用即失败，禁止模型调用。
  "core/vectorRebuild/structuredText":"export const structuredTextAvailability=async()=>({ready:false,lamaReady:false,fonts:[],message:\"本隔离用例不启用真字体\"});export async function prepareStructuredTextForRun(_pixels,_source,config){if(config?.textMode===\"font\")throw Error(\"本隔离用例禁止真字体任务\");return{};}export const recognizeStructuredText=async()=>{throw Error(\"本隔离用例禁止OCR\");};export const prepareStructuredTextInput=recognizeStructuredText;",
  "core/stores/assetStore":"export const useAssets={getState:()=>({collect:async()=>{throw Error('动作回归不验证资产磁盘边界')}})};",
  // 导出守卫宿主也隔离，避免单文件bundle把其board依赖提升为同步导入。
  "core/vectorRebuild/store":"export const requireActiveDraft=()=>({});export const probeVectorAsset=async()=>{throw Error('此动作回归不验证PNG磁盘协议');};",
  "core/vectorRebuild/exportGuard":"export const assertVectorExportDestination=()=>{throw Error('此动作回归禁止实际导出写盘');};",

  "core/vectorRebuild/runner":"export const runVectorReferenceRedraw=async()=>{throw Error('普通描摹UI回归不调用专业引擎')};",
  "modules/canvas/PrecisionCutout":"import {createElement} from 'react';export const PrecisionCutout=props=>{window.__vrMask=props;return createElement('button',{onClick:props.onClose},'蒙版测试关闭');};",
  "core/vectorRebuild":`
    export const analyzeVectorText=(...args)=>window.__vrTest.core.analyzeVectorText(...args);
    export const vectorTextFonts=(...args)=>window.__vrTest.core.vectorTextFonts(...args);
    export const openVectorRebuild=(...args)=>window.__vrTest.core.openVectorRebuild(...args);
    export const saveVectorRebuild=(...args)=>window.__vrTest.core.saveVectorRebuild(...args);
    export const runVectorRebuild=(...args)=>window.__vrTest.core.runVectorRebuild(...args);
    export const runVectorRebuildLocal=(...args)=>window.__vrTest.core.runVectorRebuildLocal(...args);
    export const cancelVectorRebuild=(...args)=>window.__vrTest.core.cancelVectorRebuild(...args);
    export const applyVectorRebuild=(...args)=>window.__vrTest.core.applyVectorRebuild(...args);`,
  "core/stores/uiStore":`
    export const toast=()=>{};export const pushError=()=>{};export const useUi=select=>select({vectorRebuildNodeId:"qa-node"});
    useUi.getState=()=>({setVectorRebuildNodeId:()=>window.__vrRoot.unmount()});`,
  // 与参考/预览动作回归相同的空配置边界；ModelPicker本体、React与PopSelect仍使用真实实现。
  "core/stores/settingsStore":`
    const settings={theme:'light',modelPickerMode:'flat',models:{providers:[],defaults:{}},network:{directAll:false}};
    export const useSettings=Object.assign(select=>select({settings}),{getState:()=>({settings})});
    export {flattenModelCard as flattenCard} from ${JSON.stringify(path.join(root,"src/core/modelCards.ts"))};
    export const providersOfRole=()=>[];export const describeModelSelection=()=>({source:'none'});
    export const modelKey=(provider,model)=>provider+'::'+model;
    export const splitModelKey=key=>{const value=key??'',index=value.indexOf('::');return index<0?{pid:value||undefined}:{pid:value.slice(0,index),model:value.slice(index+2)};};
    export const resolveModelCard=()=>{throw Error('此动作回归禁止模型调用')};`,
  "core/stores/localGgufStore":`
    const state={models:[],loaded:true};
    export const useLocalGguf=Object.assign(select=>select(state),{getState:()=>state});`,
  "core/stores/localAsrStore":`
    const state={status:undefined,loaded:true,error:''};
    export const useLocalAsr=Object.assign(select=>select(state),{getState:()=>state});`,
  "core/utils":`
    export {matchHotkey} from "./src/core/utils.ts";
    export const isTauri=true;
    export const uid=()=>crypto.randomUUID();
    export const errMsg=error=>error instanceof Error?error.message:String(error);`,
  // 候选预览字节读取边界：Panel 对本地 asset 协议预览只应经 fetchBytes（真实实现走 plugin-fs），
  // 测试用 __vrTest.fetchBytes 控制挂起/失败/返回合成 PNG 字节，不得绕过边界直载 asset.localhost。
  "core/services/assetFiles":`export const sniffExt=b=>b[0]===137?"png":b[0]===255?"jpg":b[0]===82?"webp":undefined;export const assetsDir=async()=>{throw Error("此UI回归禁止实际写盘");};export const storeAssetFile=async()=>{throw Error("此UI回归禁止实际写盘");};export const deleteAssetFile=async()=>{throw Error("此UI回归禁止实际删除");};export const assetUrl=x=>x;export const localAssetPath=src=>src.startsWith("http://asset.localhost/")?"C:/synthetic-preview.png":null;export const fetchBytes=(...args)=>window.__vrTest.fetchBytes(...args);`,
};
const boundaryPaths=new Map(Object.keys(mocks).map(key=>[normalize(path.join(root,"src",key)),key]));
const boardPath=normalize(path.join(root,"src/core/stores/boardStore"));
const bundle=await build({
  stdin:{contents:`
    import {createRoot} from "react-dom/client";
    import {createElement,Profiler} from "react";
    import {VectorRebuildEditor} from "./src/modules/canvas/VectorRebuildPanel";
    import {abortNodeTasks} from "./src/core/runControl";
    window.__vrCancel=()=>abortNodeTasks("qa-node");
    import "./src/styles/theme.css";
    import "./src/styles/base.css";
    window.__vrRender=nodeId=>{
      const host=document.getElementById("root");
      if(host.firstChild)window.__vrRoot.unmount();
      window.__vrRoot=createRoot(host);
      window.__vrRoot.render(createElement(Profiler,{id:"preview",onRender:()=>window.__vrTest?.onPreviewCommit?.()},createElement(VectorRebuildEditor,{nodeId})));
    };
    window.__vrRender("qa-node");`,resolveDir:root,loader:"tsx"},
  bundle:true,format:"esm",platform:"browser",jsx:"automatic",define:{"import.meta.env.DEV":"false"},
  write:false,outdir:"vector-ui-test-output",
  plugins:[{name:"精确宿主边界隔离",setup(builder){
    builder.onResolve({filter:/.*/},args=>{
      if(!args.path.startsWith("."))return;
      const resolved=normalize(path.resolve(path.dirname(args.importer),args.path));
      // 保留真实异步import请求，服务端可延迟响应以检验迟到undo。
      if(resolved===boardPath)return{path:"/__mock/board.mjs",external:true};
      const key=boundaryPaths.get(resolved);
      return key?{path:key,namespace:"vector-host-boundary"}:undefined;
    });
    builder.onLoad({filter:/.*/,namespace:"vector-host-boundary"},args=>({contents:mocks[args.path],loader:"js",resolveDir:root}));
  }}],
});
const js=bundle.outputFiles.find(file=>file.path.endsWith(".js"))?.text;
const css=bundle.outputFiles.find(file=>file.path.endsWith(".css"))?.text;
assert.ok(js&&css,"必须产出真实面板JS和CSS");
await fs.mkdir(evidenceDir,{recursive:true});await fs.writeFile(path.join(evidenceDir,"ui-bundle-evidence.mjs"),js);
let boardGate,boardRequested,browser;
const server=http.createServer(async(request,response)=>{
  if(request.url==="/bundle.mjs"){
    response.setHeader("content-type","text/javascript; charset=utf-8");response.end(js);
  }else if(request.url==="/style.css"){
    response.setHeader("content-type","text/css; charset=utf-8");response.end(css);
  }else if(request.url==="/__mock/board.mjs"){
    boardRequested?.resolve();await boardGate?.promise;
    response.setHeader("content-type","text/javascript; charset=utf-8");
    response.end("window.__vrTest.boardModuleLoads++;export const useBoard={getState:()=>window.__vrTest.board,subscribe:l=>window.__vrTest.board.subscribe(l)};");
  }else if(request.url==="/"){
    response.setHeader("content-type","text/html; charset=utf-8");
    response.end('<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>矢量面板独立动作回归</title><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div></body></html>');
  }else{response.statusCode=404;response.end();}
});
await new Promise(resolve=>server.listen(Number(process.env.MOMO_QA_PORT??0),"127.0.0.1",resolve));
const base=`http://127.0.0.1:${server.address().port}`;
console.log(`独立测试地址：${base}（隔离HTTP，无Vite、无产品fixture）`);

async function fixture({width=480,height=320,secondCandidate=false,textPlan=false,constraints=false,failedCandidate=false,staleRun=false,assetPreview=false,referencePreview=false,flatColors,pixelGrid=false,c1Plan,c2Size,c2Plan}={}){
  const page=await browser.newPage({viewport:{width:1400,height:900}});
  page.setDefaultTimeout(5000);
  const pageErrors=[];page.on("pageerror",error=>pageErrors.push(String(error)));
  await page.goto(base, { timeout: 120000 });
  await page.evaluate(async ({width,height,secondCandidate,textPlan,constraints,failedCandidate,staleRun,assetPreview,referencePreview,flatColors,pixelGrid,c1Plan,c2Size,c2Plan})=>{
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><path d="M0 0H${width}V${height}H0Z" fill="#20408c"/></svg>`;
    const src="data:image/svg+xml;base64,"+btoa(svg);
    const candidate={id:"c1",engine:"inkvec-constrained",engineVersion:"test-contract",svg,preview:src,width,height,elapsedMs:1000,
      objects:[{id:"face-1",tag:"候选一对象",path:`M0 0H${width}V${height}H0Z`,fill:"#20408c"}],
      document:{sourceHash:"qa-hash",generation:1,faces:[{}],edges:[{}]},quality:{status:"NEEDS_REVIEW",profile:"test-contract",issues:[]}};
    let current={schemaVersion:1,id:"qa-actions",boardId:"qa-board",nodeId:"qa-node",
      source:{src,hash:"qa-hash",width,height,revision:1},host:{src,hash:"qa-hash",width,height,revision:1},
      config:{engine:"structured-redraw",protectDetails:true,tolerance:1,lockedPalette:[]},execution:"done",attachment:"draft",
      candidates:[candidate],selectedCandidateId:"c1",protectedRegions:[],selectedObjectIds:["face-1"],operationRevision:0};
    if(flatColors!==undefined)current.config.flatColors=flatColors;
    if(pixelGrid)candidate.document.sourceBoundaryFallback='pixel-label-grid-v1';
    if(failedCandidate)candidate.quality.status="FAIL";
    if(secondCandidate)current.candidates.push({...structuredClone(candidate),id:"c2",elapsedMs:2000,
      objects:[{id:"face-1",tag:"候选二不同对象",path:`M${width/2} 0H${width}V${height}H${width/2}Z`,fill:"#f5c518"}]});
    if(textPlan||constraints){const item=(id,x)=>({text:{id,rawText:id,confirmedText:id,confirmed:false,sourceBox:[x,8,40,32],sourcePolygon:[[x,8],[x+40,8],[x+40,40],[x,40]],confidence:null,fontPostScriptName:'',fontSizePx:18,lineHeightPx:22,letterSpacingPx:0,color:'#181818',align:'left',rotationDeg:0,baselinePx:20,transform:[1,0,0,1,x,8],mode:'raster-preserved',fontConfirmed:false},glyphMask:{src:location.origin+'/slow-mask.png',hash:'a'.repeat(64)},maskConfirmed:false,background:'#ffffff',backgroundConfirmed:false,fontLicenseConfirmed:false});current.textRecovery={schemaVersion:1,sourceHash:current.source.hash,enabled:!!constraints,items:[item('文字A',8),item('文字B',100)]};}
    // 带约束草稿：保护框/锁定色板/细节保护/已启用文字恢复齐全，验证切引擎整图运行与保留
    if(constraints){current.config.protectDetails=true;current.config.lockedPalette=['#1f6feb'];current.protectedRegions=[{id:'r1',x:12,y:8,width:64,height:48}];}
    // 本地 asset 预览场景：候选 preview 换成 WebView2 真实形态的 asset.localhost URL（生产由
    // runner 的 assetUrl(stored.path) 产出）。fetchBytes 边界受控：按 URL 配置挂起/失败/返回尺寸，
    // 返回自绘合成 PNG 原字节；blob URL 创建/回收全程 spy，供生命周期断言。
    let fetchCtl=null,blobCtl=null,fetchImpl=null;
    if(assetPreview){
      candidate.preview="http://asset.localhost/C%3A%5Cfake%5Cvector%5Cc1.png";
      if(secondCandidate)current.candidates[1].preview="http://asset.localhost/C%3A%5Cfake%5Cvector%5Cc2.png";
      const makePng=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle='#20408c';g.fillRect(0,0,w,h);g.fillStyle='#f5c518';g.fillRect(4,4,Math.max(1,Math.round(w/8)),Math.max(1,Math.round(h/8)));return c.toDataURL('image/png').split(',')[1];};
      fetchCtl={log:[],finished:[],plans:new Map(),sizes:new Map(),hangs:new Map()};
      fetchImpl=async url=>{
        fetchCtl.log.push(url);
        const plan=fetchCtl.plans.get(url);
        if(plan==='hang')await new Promise(done=>fetchCtl.hangs.set(url,done));
        else if(typeof plan==='string'&&plan.startsWith('fail:'))throw Error(plan.slice(5));
        const size=fetchCtl.sizes.get(url)||[width,height];
        fetchCtl.finished.push(url);return{bytes:plan==='corrupt'?new Uint8Array([137,80,78,71]):Uint8Array.from(atob(makePng(size[0],size[1])),ch=>ch.charCodeAt(0)),mime:'image/png'};
      };
      // SVG现在直接预览真实矢量；异步位图的加载、错误与迟到守卫在冻结参考视图验证。
      if(referencePreview){
        for(const [i,c] of current.candidates.entries()){
          const size=i&&c2Size?c2Size:[width,height],url=c.preview,bytes=(!i?c1Plan:c2Plan)==='corrupt'?new Uint8Array([137,80,78,71]):Uint8Array.from(atob(makePng(size[0],size[1])),ch=>ch.charCodeAt(0));
          const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
          c.referenceInput={paletteColors:4,reference:{schemaVersion:1,id:c.id+'-reference',src:url,hash,width:size[0],height:size[1],referenceToSource:[1,0,0,0,1,0,0,0,1],dejpeg:{observedSuccess:false}}};
          c.preview=src;
        }
      }
      const origCreate=URL.createObjectURL.bind(URL),origRevoke=URL.revokeObjectURL.bind(URL);
      blobCtl={created:[],revoked:[]};
      URL.createObjectURL=blob=>{const url=origCreate(blob);blobCtl.created.push(url);return url;};
      URL.revokeObjectURL=url=>{blobCtl.revoked.push(url);return origRevoke(url);};
      // 首次读取随挂载立即发生，挂起/失败计划必须在渲染前预置（c1Plan/c2Size 经 fixture 传入）
      if(c1Plan)fetchCtl.plans.set("http://asset.localhost/C%3A%5Cfake%5Cvector%5Cc1.png",c1Plan);
      if(c2Plan)fetchCtl.plans.set("http://asset.localhost/C%3A%5Cfake%5Cvector%5Cc2.png",c2Plan);
      if(c2Size)fetchCtl.sizes.set("http://asset.localhost/C%3A%5Cfake%5Cvector%5Cc2.png",c2Size);
    }
    const stats={rev:0,saves:0,errors:0,opens:0,globalRuns:0,localRuns:0,cancels:0,applies:0,applyCommits:0,
      runSignalAborted:false,applySignalAborted:false,lastRunOprev:-1,undos:0};
    let failNextSave=false,runGate,applyGate,runQuality,runFailure,staleFailure="";
    const abortError=message=>Object.assign(new Error(message),{name:"AbortError"});
    const mirrorDraft=()=>{const node=board.nodes.find(n=>n.id==="qa-node");if(node)node.data={...node.data,vectorRebuild:structuredClone(current)};};
    const run=(local,draft,signal)=>new Promise((resolve,reject)=>{
      if(local)stats.localRuns++;else stats.globalRuns++;
      stats.lastRunOprev=draft.operationRevision??-1;
      // 记录传给核心的权威草稿约束形态：runner 只应在 native payload 里投影，草稿本身必须原样保留
      stats.lastRunConstraints={engine:draft.config.engine,protectDetails:!!draft.config.protectDetails,regions:draft.protectedRegions.length,palette:draft.config.lockedPalette.length,textEnabled:!!draft.textRecovery?.enabled};
      stats.lastRunFlatColors=draft.config.flatColors;
      signal?.addEventListener("abort",()=>{stats.runSignalAborted=true;});
      if(staleRun){current={...current,execution:"running",error:undefined,operationRevision:current.operationRevision+1};stats.rev=current.operationRevision;mirrorDraft();boardEmit();}
      runGate={resolve:()=>{
        if(runFailure){current={...current,execution:"failed",error:runFailure,operationRevision:current.operationRevision+1};stats.rev=current.operationRevision;resolve(structuredClone(current));return;}
        if(runQuality){
          const next={...structuredClone(current.candidates[0]),id:`nullable-${stats.globalRuns}`,
            quality:{status:"NEEDS_REVIEW",profile:"native-option-contract",issues:[],...runQuality}};
          current={...current,candidates:[...current.candidates,next],selectedCandidateId:next.id};
        }
        current={...current,execution:"done"};mirrorDraft();resolve(structuredClone(current));
      },reject};
    });
    const boardListeners=new Set();
    const board={activeId:"qa-board",canUndo:true,nodes:[{id:"qa-node",data:{src}}],boards:{"qa-board":{id:"qa-board"}},undo:()=>{stats.undos++;},
      subscribe:listener=>{boardListeners.add(listener);return()=>boardListeners.delete(listener);}};
    const boardEmit=()=>{for(const listener of [...boardListeners])listener();};
    window.__vrTest={stats,board,boardModuleLoads:0,peek:()=>structuredClone(current),
      ...(fetchCtl?{fetch:fetchCtl,fetchBytes:fetchImpl,blob:blobCtl}:{}),
      previewCommits:[],onPreviewCommit:()=>{const q=window.__vrTest;if(q.recordPreviewCommits)q.previewCommits.push({label:[...document.querySelectorAll("label")].find(n=>n.textContent.includes("当前候选"))?.querySelector(".pop-trigger")?.textContent,src:document.querySelector('img[alt="矢量候选预览"]')?.getAttribute("src")});},
      failNextSave:()=>{failNextSave=true;},resolveRun:()=>runGate?.resolve(),resolveApply:()=>applyGate?.resolve(),
      setRunQuality:quality=>{runQuality=quality;},setRunFailure:message=>{runFailure=message;},setStaleFailure:message=>{staleFailure=message;
        // 核心超时独立落库，不依赖关闭触发取消；A14/A15的终态断言保持原样。
        if(staleRun)setTimeout(()=>{
          current={...current,execution:"failed",error:message,operationRevision:current.operationRevision+1};
          stats.rev=current.operationRevision;mirrorDraft();boardEmit();
        },450);
      },
      core:{
        analyzeVectorText:(draft,_progress,signal)=>run(false,draft,signal),
        vectorTextFonts:async()=>[{postScriptName:"ArialMT",family:"Arial",label:"Arial"}],
        openVectorRebuild:async(_nodeId,signal)=>{signal?.throwIfAborted();stats.opens++;
          if(board.activeId!==current.boardId)throw Error("已切换画布");return structuredClone(current);},
        saveVectorRebuild:draft=>{
          if(failNextSave||draft.operationRevision!==current.operationRevision){failNextSave=false;stats.errors++;throw Error("CAS 失配：草稿已在别处修改");}
          current=structuredClone({...draft,operationRevision:current.operationRevision+1});
          stats.rev=current.operationRevision;stats.saves++;return structuredClone(current);
        },
        runVectorRebuild:(draft,_progress,signal)=>run(false,draft,signal),
        runVectorRebuildLocal:(draft,_progress,signal)=>run(true,draft,signal),
        cancelVectorRebuild:()=>{stats.cancels++;runGate?.reject(abortError("已取消"));
          if(staleRun)setTimeout(()=>{
            current={...current,execution:staleFailure?"failed":"canceled",error:staleFailure||undefined,operationRevision:current.operationRevision+1};
            stats.rev=current.operationRevision;mirrorDraft();boardEmit();
          },450);},
        applyVectorRebuild:(_draft,signal)=>new Promise((resolve,reject)=>{
          stats.applies++;signal?.addEventListener("abort",()=>{stats.applySignalAborted=true;reject(abortError("已中断"));});
          applyGate={resolve:()=>{if(!signal?.aborted){stats.applyCommits++;resolve();}}};
        }),
      }};
  },{width,height,secondCandidate,textPlan,constraints,failedCandidate,staleRun,assetPreview,referencePreview,flatColors,pixelGrid,c1Plan,c2Size,c2Plan});
  await page.addScriptTag({type:"module",url:`${base}/bundle.mjs`});
  await page.waitForSelector("[data-vr-stage-box]");
  assert.equal(await page.locator(".vr-badge").filter({hasText:"QA"}).count(),0,"Editor不得装载fixture模式");
  return{page,pageErrors};
}
const stats=page=>page.evaluate(()=>window.__vrTest.stats);
const waitStats=(page,expression,timeout=4000)=>page.waitForFunction(source=>Function("s",`return (${source})`)(window.__vrTest.stats),expression,{timeout,polling:25});

// 分步布局下通过真实点击展开入口，不修改DOM的open状态。
async function vrStep(page, number) {
  const step=page.locator('[data-vr-step="'+number+'"]');
  if(await step.count() && !await step.evaluate(el=>el.open)) await step.locator(':scope > summary').click();
}
async function vrSection(page, text) {
  await vrStep(page, /质量问题定位|编辑结构统计/.test(text)?3:2);
  const more=page.locator('[data-vr-more]');
  if(!/质量问题定位|编辑结构统计/.test(text) && await more.count() && !await more.evaluate(el=>el.open)) await more.locator(':scope > summary').click();
  const summary=page.locator('summary').filter({hasText:text}).first();
  if(!await summary.evaluate(el=>el.parentElement.open)) await summary.click({position:{x:5,y:8}});
}
async function vrTip(page, locator) {
  const trigger=locator.locator('[role=button][aria-expanded]').first();
  await trigger.hover();await page.waitForFunction(el=>!!el.getAttribute('aria-describedby'),await trigger.elementHandle());const id=await trigger.getAttribute('aria-describedby');const tip=page.locator('[role=tooltip][id='+JSON.stringify(id)+']');await tip.waitFor();const text=await tip.innerText();await page.mouse.move(1,1);await page.waitForTimeout(160);return text;
}
const rerun=async page=>{await vrStep(page,3);return page.locator('[data-vr-run]');};
const advanced=async page=>vrSection(page,'高级参数');
const protection=async page=>vrSection(page,'保护区域（');
const switchEngine=async(page,label)=>{
  const map={"受约束重建":"inkvec-constrained","质量描摹（实验候选）":"inkvec-quality","智能矢量":"smart-vector"};
  await vrStep(page,1);await page.locator('[data-vr-engine="'+map[label]+'"]').click();
  await page.waitForFunction(engine=>window.__vrTest.peek().config.engine===engine,map[label]);
  if(label!=="智能矢量") await vrStep(page,2);
};
async function test(name,options,body){
  if(process.env.VECTOR_GUI_CASE_PATTERN&&!new RegExp(process.env.VECTOR_GUI_CASE_PATTERN).test(name))return;
  boardGate=undefined;boardRequested=undefined;let page,pageErrors=[];
  try{
    const loaded=await fixture(options);page=loaded.page;pageErrors=loaded.pageErrors;if(/^F[124]/.test(name))await vrStep(page,2);await body(page);
    assert.deepEqual(loaded.pageErrors,[],"页面不得出现未捕获脚本错误");rows.push({name,passed:true});console.log(`PASS ${name}`);
  }catch(error){
    rows.push({name,passed:false,error:error.message,pageErrors});console.log(`FAIL ${name}：${error.message}`);
    if(pageErrors.length)console.log(`PAGEERROR ${name}：${pageErrors.join(" | ")}`);
    if(page)await page.screenshot({path:path.join(evidenceDir,`ui-actions-${name.split(" ")[0]}-failed.png`)}).catch(()=>{});
  }finally{boardGate?.resolve();await page?.close();}
}
// 使用真实模块网络响应作闸，保证不是只测undo最初的await。
async function waitBoardRequest(){
  let timer;
  try{await Promise.race([boardRequested.promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("未进入真实异步board模块请求")),4000);})]);}
  finally{clearTimeout(timer);}
}
try{
  await fs.mkdir(evidenceDir,{recursive:true});browser=await chromium.launch({executablePath:chrome,headless:true});
  await test("A1 改结构化细节后运行使用保存成功的新版本",{},async page=>{
    await vrStep(page,2);await page.getByRole('button',{name:'精细',exact:true}).click();await page.getByRole('button',{name:'简洁',exact:true}).click();
    await waitStats(page,'s.saves >= 2');const before=await stats(page);await (await rerun(page)).click();await waitStats(page,'s.globalRuns === 1');assert.equal((await stats(page)).lastRunOprev,before.rev);assert.equal(await page.evaluate(()=>window.__vrTest.peek().config.tolerance),1.5);await page.evaluate(()=>window.__vrTest.resolveRun());
  });
  await test("A2 旧引擎局部重算禁用并解释原因",{},async page=>{
    await vrSection(page,'对象与局部重算');const button=page.getByRole('button',{name:'局部重算',exact:true});assert.equal(await button.isDisabled(),true);assert.match(await button.getAttribute('title'),/已下线/);assert.equal((await stats(page)).localRuns,0);
  });
  await test("A2b 对象说明反映实际图形和选中数量",{},async page=>{
    await vrSection(page,"对象与局部重算");
    const summary=page.locator(".vr-advanced > summary").filter({hasText:"对象与局部重算"});
    const tip=summary.locator("[role=button]");
    assert.equal(await tip.getAttribute("aria-label"),"对象与局部重算（1 个图形对象 · 已选 1）说明");
    const checkbox=page.locator(".vr-object-row input[type=checkbox]").first();
    await checkbox.uncheck();
    await page.waitForFunction(el=>el.getAttribute("aria-label")==="对象与局部重算（1 个图形对象 · 已选 0）说明",await tip.elementHandle());
    if(process.env.MOMO_QA_EVIDENCE){
      for(const [theme,width] of [["light",1400],["dark",1400],["black",1400],["light",720]]){
        await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
        await page.setViewportSize({width,height:900});await tip.scrollIntoViewIfNeeded();await tip.hover();
        await page.locator("[role=tooltip]").waitFor();
        await page.screenshot({path:path.join(process.env.MOMO_QA_EVIDENCE,"vector-"+theme+"-"+width+".png"),animations:"disabled"});
        await page.mouse.move(1,1);await page.waitForTimeout(160);
      }
    }
  });
  await test("A3 取消按钮立即中止运行且不受action防重锁阻挡",{},async page=>{
    await (await rerun(page)).click();await waitStats(page,"s.globalRuns === 1");
    await page.getByRole("button",{name:"取消重建",exact:true}).click();await waitStats(page,"s.cancels === 1",1500);
    assert.equal((await stats(page)).runSignalAborted,true);await (await rerun(page)).waitFor();
  });
  await test("A4 应用等待时关闭后台完成且重开只应用一次",{},async page=>{
    await page.getByRole("button",{name:"替换原图",exact:true}).click();await waitStats(page,"s.applies === 1");
    await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.keyboard.press("Escape");await page.waitForFunction(()=>!document.querySelector(".vr-dialog"));
    assert.equal((await stats(page)).applySignalAborted,false);
    await page.evaluate(()=>window.__vrRender("qa-node"));await page.waitForSelector("[data-vr-stage-box]");
    await page.evaluate(()=>window.__vrTest.resolveApply());await waitStats(page,"s.applyCommits === 1");
    assert.equal((await stats(page)).applies,1);
  });
  await test("A4b 显式取消后台应用后无迟到应用",{},async page=>{
    await page.getByRole("button",{name:"替换原图",exact:true}).click();await waitStats(page,"s.applies === 1");
    await page.getByRole("button",{name:"关闭矢量重建",exact:true}).click();
    await page.evaluate(()=>window.__vrCancel());await waitStats(page,"s.applySignalAborted === true");
    await page.evaluate(()=>window.__vrTest.resolveApply());assert.equal((await stats(page)).applyCommits,0);
  });
  await test("A5 CAS保存失败回读权威结构化细节",{},async page=>{
    await vrStep(page,2);await page.evaluate(()=>window.__vrTest.failNextSave());await page.getByRole('button',{name:'精细',exact:true}).click();await waitStats(page,'s.errors === 1');assert.equal((await stats(page)).globalRuns,0);assert.equal(await page.evaluate(()=>window.__vrTest.peek().config.tolerance),1);
  });
  await test("A7 候选切换清理前一候选的路径选择",{secondCandidate:true},async page=>{
    await page.locator("label").filter({hasText:"当前候选"}).locator(".pop-trigger").click();
    await page.locator(".pop-item").filter({hasText:"2.0s"}).click();
    await page.waitForFunction(()=>window.__vrTest.peek().selectedCandidateId==="c2");
    assert.deepEqual(await page.evaluate(()=>window.__vrTest.peek().selectedObjectIds),[]);
    await vrSection(page,"对象与局部重算");
    assert.equal(await page.getByRole("button",{name:"局部重算",exact:true}).isDisabled(),true);
  });
  await test("A8 模式仅保留结构化与智能矢量，旧候选可看",{},async page=>{
    await vrStep(page,1);assert.deepEqual(await page.locator('[data-vr-engine]').evaluateAll(items=>items.map(item=>item.dataset.vrEngine)),['structured-redraw','smart-vector']);assert.equal(await page.getByRole('button',{name:'替换原图',exact:true}).isDisabled(),false);
  });
  await test("A9 undo异步模块返回前关闭后台继续且只撤销一次",{},async page=>{
    boardGate=defer();boardRequested=defer();await page.getByRole("button",{name:"撤销",exact:true}).click();await waitBoardRequest();
    await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.keyboard.press("Escape");await page.waitForFunction(()=>!document.querySelector(".vr-dialog"));
    boardGate.resolve();await waitStats(page,"s.undos === 1");
    await page.evaluate(()=>window.__vrRender("qa-node"));await page.waitForSelector("[data-vr-stage-box]");
    assert.equal((await stats(page)).undos,1);
  });
  await test("A9b 显式取消后台撤销后异步模块迟到不得撤销",{},async page=>{
    boardGate=defer();boardRequested=defer();await page.getByRole("button",{name:"撤销",exact:true}).click();await waitBoardRequest();
    await page.getByRole("button",{name:"关闭矢量重建",exact:true}).click();
    assert.equal(await page.evaluate(()=>window.__vrCancel()),1);
    boardGate.resolve();await page.waitForFunction(()=>window.__vrTest.boardModuleLoads===1);
    await page.waitForTimeout(50);assert.equal((await stats(page)).undos,0);
  });
  await test("A10 undo异步模块返回前切画布不得撤销其它画布",{},async page=>{
    boardGate=defer();boardRequested=defer();await page.getByRole("button",{name:"撤销",exact:true}).click();await waitBoardRequest();
    await page.evaluate(()=>{window.__vrTest.board.activeId="other-board";window.__vrTest.board.boards["other-board"]={id:"other-board"};});
    boardGate.resolve();await page.waitForFunction(()=>window.__vrTest.boardModuleLoads===1);assert.equal((await stats(page)).undos,0);
  });
  await test("A11 同一画布正常undo仍执行一次并重开草稿",{},async page=>{
    const opens=(await stats(page)).opens;await page.getByRole("button",{name:"撤销",exact:true}).click();await waitStats(page,"s.undos === 1");
    await waitStats(page,`s.opens === ${opens+1}`);assert.equal((await stats(page)).undos,1);
  });
  await test("A12 首次运行返回null或异常质量数值不使React空白",{},async page=>{
    const qualityCases=[
      {rmse:null,edgeIou:null,alphaIou:null},
      {rmse:NaN,edgeIou:Infinity,alphaIou:-Infinity},
      {rmse:"0.1",edgeIou:{value:.5},alphaIou:[]},
    ];
    for(let i=0;i<qualityCases.length;i++){
      await page.evaluate(quality=>window.__vrTest.setRunQuality(quality),qualityCases[i]);
      await (await rerun(page)).click();await waitStats(page,`s.globalRuns === ${i+1}`);
      await page.evaluate(()=>window.__vrTest.resolveRun());
      await (await rerun(page)).waitFor();
      assert.equal(await page.locator(".vr-dialog").count(),1,"首次返回候选后组件必须仍挂载");
      await page.locator(".vr-quality").getByText("待复核",{exact:true}).waitFor();
      assert.equal(await (await rerun(page)).isEnabled(),true,"异常指标不得锁死重建按钮");
      assert.equal(await page.getByRole("button",{name:"替换原图",exact:true}).isEnabled(),true,"待复核候选仍可按原门槛应用");
      assert.doesNotMatch(await page.locator(".vr-quality").innerText(),/NaN|Infinity|\[object Object\]/,"异常指标不能冒充已计算指标展示");
    }
  });
  await test("A13 核心返回已保存失败草稿时明确显示具体原因",{},async page=>{
    const before=await page.evaluate(()=>window.__vrTest.peek());
    await page.evaluate(()=>window.__vrTest.setRunFailure("拓扑交叉检查超过预算"));
    await (await rerun(page)).click();await waitStats(page,"s.globalRuns === 1");
    await page.evaluate(()=>window.__vrTest.resolveRun());
    await page.getByRole("alert").filter({hasText:"拓扑交叉检查超过预算"}).waitFor();
    const after=await page.evaluate(()=>window.__vrTest.peek());
    assert.equal(after.execution,"failed");assert.deepEqual(after.candidates,before.candidates);
    assert.deepEqual(after.source,before.source);assert.equal(await (await rerun(page)).isEnabled(),true);
  });
  await test("A14 关闭后立即重开同步权威终态退出永久running",{staleRun:true},async page=>{
    await (await rerun(page)).click();await waitStats(page,"s.globalRuns === 1");
    await page.evaluate(()=>window.__vrTest.setStaleFailure("矢量重建超时（600秒无结果），任务已中止"));
    await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.keyboard.press("Escape");await page.waitForFunction(()=>!document.querySelector(".vr-dialog"));
    await page.evaluate(()=>window.__vrRender("qa-node"));await page.waitForSelector("[data-vr-stage-box]");
    // 重开瞬间旧任务仍在取消中：open 返回 running，面板 busy
    await page.getByRole("button",{name:"取消重建",exact:true}).waitFor();
    assert.equal((await page.evaluate(()=>window.__vrTest.peek().execution)),"running");
    // 旧任务迟到持久化 failed：新面板必须退出 busy、显示原因且重建可再次点击
    await page.getByRole("alert").filter({hasText:"操作超时，请稍后重试"}).waitFor();await page.locator("[data-vr-error-details]").click();assert.ok((await page.locator("[data-vr-error-raw]").innerText()).includes("矢量重建超时（600秒无结果），任务已中止"));
    await (await rerun(page)).waitFor();assert.equal(await (await rerun(page)).isEnabled(),true);
    assert.equal((await page.evaluate(()=>window.__vrTest.peek().execution)),"failed");
    await (await rerun(page)).click();await waitStats(page,"s.globalRuns === 2");
  });
  await test("A15 订阅前终态已落库且无后续通知仍退出running",{staleRun:true},async page=>{
    boardGate=defer();boardRequested=defer();
    await (await rerun(page)).click();await waitStats(page,"s.globalRuns === 1");await waitBoardRequest();
    await page.evaluate(()=>window.__vrTest.setStaleFailure("引擎超时，已终止本任务进程"));
    await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.keyboard.press("Escape");await page.waitForFunction(()=>!document.querySelector(".vr-dialog"));
    await page.evaluate(()=>window.__vrRender("qa-node"));await page.waitForSelector("[data-vr-stage-box]");
    await page.getByRole("button",{name:"取消重建",exact:true}).waitFor();
    await page.waitForFunction(()=>window.__vrTest.peek().execution==="failed");
    assert.equal(await page.evaluate(()=>window.__vrTest.boardModuleLoads),0,"终态通知必须先于订阅模块返回");
    // 之后只释放模块，不再写store或发送通知：验证订阅建立后的立即核对。
    boardGate.resolve();
    await page.getByRole("alert").filter({hasText:"操作超时，请稍后重试"}).waitFor();await page.locator("[data-vr-error-details]").click();assert.ok((await page.locator("[data-vr-error-raw]").innerText()).includes("引擎超时，已终止本任务进程"));
    await (await rerun(page)).waitFor();assert.equal(await (await rerun(page)).isEnabled(),true);
    assert.equal(await page.evaluate(()=>window.__vrTest.boardModuleLoads),1);
  });
  const C1_URL="http://asset.localhost/C%3A%5Cfake%5Cvector%5Cc1.png",C2_URL="http://asset.localhost/C%3A%5Cfake%5Cvector%5Cc2.png";
  await test("P1 本地asset候选预览读原字节真实解码原尺寸",{assetPreview:true},async page=>{
    // 真实 <img>+naturalWidth 验证：不是只查 src 字符串，必须真实解码成功且为合成 PNG 原始尺寸
    await page.waitForFunction(()=>{const el=document.querySelector('img[alt="矢量候选预览"]');return el&&el.src.startsWith("blob:")&&el.naturalWidth>0&&el.naturalHeight>0;});
    const natural=await page.evaluate(()=>{const el=document.querySelector('img[alt="矢量候选预览"]');return{w:el.naturalWidth,h:el.naturalHeight};});
    assert.equal(natural.w,480,"预览必须按原 PNG 宽度解码，不得降像素");assert.equal(natural.h,320,"预览必须按原 PNG 高度解码，不得降像素");
    assert.deepEqual(await page.evaluate(()=>window.__vrTest.fetch.log),[C1_URL],"必须且只经 fetchBytes 读取当前候选原字节");
    assert.equal(await page.locator('[data-vr-preview-error]').count(),0,"正常读取不得出现错误提示");
    assert.ok(await page.evaluate(()=>document.querySelector('img[alt="原图"]').naturalWidth>0),"叠加视图下原图同屏可正常解码");
  });
  await test("P2 切候选拒绝迟到读不串图且加载窗口不误报",{assetPreview:true,referencePreview:true,secondCandidate:true,c1Plan:"hang",c2Size:[320,200]},async page=>{
    await page.getByRole("button",{name:"高清参考",exact:true}).click();
    await page.locator('[data-vr-preview-loading]').waitFor();
    assert.equal(await page.locator('[data-vr-preview-error]').count(),0,"异步加载窗口不得误报失败");
    assert.equal(await page.locator('img[alt="独立高清参考，待复核"]').count(),0,"未取到字节前不得渲染候选图（含直载破图）");
    await page.locator("label").filter({hasText:"当前候选"}).locator(".pop-trigger").click();
    await page.locator(".pop-item").filter({hasText:"2.0s"}).click();
    await page.waitForFunction(()=>window.__vrTest.peek().selectedCandidateId==="c2");
    await page.waitForFunction(()=>{const el=document.querySelector('img[alt="独立高清参考，待复核"]');return el&&el.src.startsWith("blob:")&&el.naturalWidth===320&&el.naturalHeight===200;});
    const before=await page.evaluate(()=>({src:document.querySelector('img[alt="独立高清参考，待复核"]').src,created:[...window.__vrTest.blob.created]}));
    await page.evaluate(url=>window.__vrTest.fetch.hangs.get(url)?.(),C1_URL); // c1 迟到返回
    await page.waitForTimeout(200);
    const after=await page.evaluate(()=>{const el=document.querySelector('img[alt="独立高清参考，待复核"]');return{w:el.naturalWidth,h:el.naturalHeight,src:el.src,created:[...window.__vrTest.blob.created]};});
    assert.equal(after.w,320,"迟到读不得串成旧候选图");assert.equal(after.h,200,"迟到读不得串成旧候选图");
    assert.equal(after.src,before.src,"迟到读不得改写当前预览地址");
    assert.deepEqual(after.created,before.created,"迟到读不得再建新 blob");
  });
  await test("P3 切换与关闭按所有权回收预览blob",{assetPreview:true,secondCandidate:true},async page=>{
    await page.waitForFunction(()=>{const el=document.querySelector('img[alt="矢量候选预览"]');return el&&el.src.startsWith("blob:")&&el.naturalWidth>0;});
    const first=await page.evaluate(()=>document.querySelector('img[alt="矢量候选预览"]').src);
    await page.locator("label").filter({hasText:"当前候选"}).locator(".pop-trigger").click();
    await page.locator(".pop-item").filter({hasText:"2.0s"}).click();
    await page.waitForFunction(url=>{const el=document.querySelector('img[alt="矢量候选预览"]');return el&&el.src.startsWith("blob:")&&el.src!==url;},first);
    assert.ok(await page.evaluate(url=>window.__vrTest.blob.revoked.includes(url),first),"切换候选必须回收旧候选的面板私有 blob");
    const second=await page.evaluate(()=>document.querySelector('img[alt="矢量候选预览"]').src);
    // 点击下拉项后该项卸载、焦点回落 body，Esc 不再冒泡进弹层：先把焦点移回对话框内再关闭
    await page.locator('button[aria-label="关闭矢量重建"]').focus();
    await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.keyboard.press("Escape");await page.waitForFunction(()=>!document.querySelector(".vr-dialog"));
    assert.ok(await page.evaluate(url=>window.__vrTest.blob.revoked.includes(url),second),"关闭/换节点卸载必须回收自有 blob");
  });
  await test("P4 预览缺文件错误可见且原图不受影响",{assetPreview:true,referencePreview:true,c1Plan:"fail:系统找不到指定的文件"},async page=>{
    await page.getByRole("button",{name:"高清参考",exact:true}).click();
    await page.locator('[data-vr-preview-error]').waitFor();
    const text=await page.locator('[data-vr-preview-error]').innerText();
    assert.match(text,/参考预览读取失败/);assert.match(text,/系统找不到指定的文件/);
    assert.equal(await page.locator('img[alt="独立高清参考，待复核"]').count(),0,"缺文件候选不得渲染破图");
    await page.getByRole("button",{name:"原图",exact:true}).click();await page.waitForFunction(()=>document.querySelector('img[alt="原图"]')?.naturalWidth>0);
    assert.ok(await page.evaluate(()=>document.querySelector('img[alt="原图"]').naturalWidth>0),"原图预览不受候选缺文件影响，也不得拿原图冒充候选");
    assert.equal(await page.evaluate(()=>window.__vrTest.blob.created.filter(url=>!window.__vrTest.blob.revoked.includes(url)).length),0,"失败路径不得遗留 blob");
  });
  await test("P5 关闭中尚未完成的读取不能再创建blob",{assetPreview:true,referencePreview:true,c1Plan:"hang"},async page=>{
    await page.getByRole("button",{name:"高清参考",exact:true}).click();
    await page.waitForFunction(url=>window.__vrTest.fetch.hangs.has(url),C1_URL);
    const createdBeforeClose=await page.evaluate(()=>[...window.__vrTest.blob.created]);
    await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.keyboard.press("Escape");await page.waitForFunction(()=>!document.querySelector(".vr-dialog"));
    await page.evaluate(url=>window.__vrTest.fetch.hangs.get(url)(),C1_URL);
    await page.waitForFunction(url=>window.__vrTest.fetch.finished.includes(url),C1_URL);
    await page.waitForTimeout(50);
    assert.deepEqual(await page.evaluate(()=>window.__vrTest.blob.created),createdBeforeClose,"已卸载面板的迟到读不得创建无人回收的URL");
  });
  await test("P6 已显示A切到等待读取的B时每次commit均不得显示A",{assetPreview:true,secondCandidate:true,c2Plan:"hang"},async page=>{
    await page.waitForFunction(()=>document.querySelector('img[alt="矢量候选预览"]')?.naturalWidth>0);
    const old=await page.evaluate(()=>document.querySelector('img[alt="矢量候选预览"]').src);
    await page.evaluate(()=>{window.__vrTest.recordPreviewCommits=true;window.__vrTest.previewCommits=[];});
    await page.locator("label").filter({hasText:"当前候选"}).locator(".pop-trigger").click();await page.locator(".pop-item").filter({hasText:"2.0s"}).click();
    await page.waitForFunction(url=>window.__vrTest.fetch.hangs.has(url),C2_URL);
    const commits=await page.evaluate(()=>window.__vrTest.previewCommits);const current=commits.filter(c=>c.label?.includes("2.0s"));
    assert.ok(current.length>0,"必须观察候选B真实React commit");assert.ok(current.every(c=>c.src!==old),"候选B的首个commit也不得短暂显示旧A");
    await page.evaluate(url=>window.__vrTest.fetch.hangs.get(url)(),C2_URL);
  });
  await test("P7 损坏PNG解码错误可见且撤下破图",{assetPreview:true,referencePreview:true,c1Plan:"corrupt"},async page=>{
    await page.getByRole("button",{name:"高清参考",exact:true}).click();
    await page.locator('[data-vr-preview-error]').waitFor();assert.match(await page.locator('[data-vr-preview-error]').innerText(),/解码失败/);
    assert.equal(await page.locator('img[alt="独立高清参考，待复核"]').count(),0,"解码失败不得留下破图冒充候选");
  });
  await test("E4 智能矢量共享参数运行时冻结，完成后恢复",{},async page=>{
    await switchEngine(page,"智能矢量");
    const background=page.getByRole('checkbox',{name:'去底色',exact:true});
    const group=page.getByRole('checkbox',{name:'同色自动分组',exact:true});
    assert.equal(await background.isChecked(),false);assert.equal(await group.isChecked(),true);
    await background.check();await group.uncheck();
    await page.waitForFunction(()=>window.__vrTest.peek().config.smart.removeBackground===true && window.__vrTest.peek().config.smart.groupColors===false);
    await (await rerun(page)).click();await waitStats(page,"s.globalRuns===1");
    assert.equal(await background.isDisabled(),true);assert.equal(await group.isDisabled(),true);
    await page.evaluate(()=>window.__vrTest.resolveRun());await (await rerun(page)).waitFor();
    assert.equal(await background.isDisabled(),false);assert.equal(await group.isDisabled(),false);
  });
}finally{
  boardGate?.resolve();await browser?.close();await new Promise(resolve=>server.close(resolve));
}
await fs.writeFile(path.join(evidenceDir,"ui-actions-independent-results.json"),JSON.stringify({
  scope:"生产Editor无fixture；真实React/DOM/CSS；core与宿主边界隔离，非原生GUI和真实引擎验收",root,rows,
},null,2));
console.log(`${rows.filter(row=>row.passed).length}/${rows.length}项通过`);
process.exitCode=rows.every(row=>row.passed)?0:1;
