import {partMember,readPartVector} from '../../../core/partsVector';
import {useEffect,useMemo,useState} from 'react';
import type {QuickElementJob} from '../../../core/types';
import {partsExportData,exportParts,partsFilename,PARTS_FONT_FILES_NOTICE} from '../../../core/partsAssembly';
import {productionPrefs} from '../../../core/productionTools';
import {errMsg,isTauri} from '../../../core/utils';
import {NumberInput} from '../../../ui/NumberInput';
import {AssemblyPreview} from './AssemblyPreview';
import {quickElementReady} from '../../../core/quickElementRules';

export function ExportStep({job,current,busy,onAction,onError}: {job:QuickElementJob;current:boolean;busy:boolean;onAction:(fn:()=>Promise<void>)=>void;onError:(message:string)=>void}) {
  const [dpi,setDpi]=useState(300),[preview,setPreview]=useState(''),[configured,setConfigured]=useState(false),[loading,setLoading]=useState(false);
  const [includeBitmaps,setIncludeBitmaps]=useState(true),[includeBackground,setIncludeBackground]=useState(false);
  const [includeOpenFonts,setIncludeOpenFonts]=useState(false);
  const chosen=useMemo(()=>job.items.filter(i=>i.selected&&!job.assembly?.hidden?.includes(i.id)&&quickElementReady(job,i)),[job]);
  const reason='请先在 设计工具→生产 配置 Python 与 ICC';
  useEffect(()=>{let cancel=false;if(!current)return;setLoading(true);
    void partsExportData(job).then(data=>{if(!cancel)setPreview(data.composite);}).catch(e=>{if(!cancel)onError(errMsg(e));}).finally(()=>{if(!cancel)setLoading(false);});
    void productionPrefs().then(p=>{if(!cancel)setConfigured(!!p.pythonPath&&!!p.iccPath);}).catch(()=>{});
    return()=>{cancel=true;};
  },[job,current]);
  const run=(format:'psd'|'tiff'|'rgb'|'cmyk'|'zip')=>onAction(async()=>{await exportParts(job,format,dpi,{includeOpenFonts});});
  return <div className="qe-body qe-export"><AssemblyPreview src={preview} reference={job.sourceSrc} loading={loading}/>
    <section className="qe-controls"><h3>⑤ 导出</h3><p className="qe-hint">{partsFilename(job)}</p>
    {!current&&<p className="qe-task-error">请返回④准备原位预览，然后直接导出。</p>}
    <fieldset disabled={busy||!current}><label>印刷 DPI<NumberInput className="input sm" value={dpi} min={1} max={2400} step={1} onChange={e=>setDpi(Math.max(1,Math.min(2400,Math.round(Number(e.target.value)||300))))}/></label>
    <label className="qe-check"><input type="checkbox" checked={includeOpenFonts} onChange={e=>setIncludeOpenFonts(e.target.checked)}/>附带开源字体文件</label><p className="qe-hint">{PARTS_FONT_FILES_NOTICE}PSD、分层 TIF 和素材包附带字体名称及用字清单。</p>
    <div className="qe-export-card"><b>分层 PSD</b><p>透明件独立成层，附隐藏的「原总稿（参考）」。</p><button className="btn primary" onClick={()=>run('psd')}>导出分层 PSD</button></div>
    <div className="qe-export-card"><b>印刷单层 TIF</b><p>{job.assembly?.background==='transparent'?'透明背景将以白色压平。':'合成图压平，写入指定 DPI。'}</p>
      <div className="qe-toolbar"><button className="btn" disabled={!isTauri} title={!isTauri?'仅 MOMO 桌面版可用':undefined} onClick={()=>run('rgb')}>导出印刷 TIF（RGB）</button>
      <button className="btn" disabled={!isTauri||!configured} title={!configured?reason:!isTauri?'仅 MOMO 桌面版可用':undefined} onClick={()=>run('cmyk')}>导出印刷 TIF（CMYK）</button></div>
      {!isTauri&&<small>印刷 TIF 仅桌面版可用。</small>}{!configured&&<small>{reason}</small>}
      <button className="btn" disabled={!isTauri} title={!isTauri?'仅 MOMO 桌面版可用':undefined} onClick={()=>run('tiff')}>导出分层 TIF（Photoshop）</button>
      <small>Photoshop 可直接编辑图层；其他软件只显示合成图</small>
    </div>
    <div className="qe-export-card"><b>原位矢量总稿</b>
      {chosen.map(i=><p className="qe-hint" key={i.id}>{i.name} · {readPartVector(partMember(job,i.id,true))?'已矢量化':'未矢量化'}</p>)}
      <label><input type="checkbox" checked={includeBitmaps} onChange={e=>setIncludeBitmaps(e.target.checked)}/>包含未矢量化部件</label>
      <label><input type="checkbox" checked={includeBackground} onChange={e=>setIncludeBackground(e.target.checked)}/>包含底色层</label>
      <div className="qe-toolbar"><button className="btn" aria-label="导出原位矢量总稿 SVG" onClick={()=>onAction(async()=>{await exportParts(job,'svg',dpi,{includeBitmaps,includeBackground});})}>导出 SVG</button>
      <button className="btn" aria-label="导出原位矢量总稿 PDF" disabled={!isTauri} title={!isTauri?'仅 MOMO 桌面版支持 PDF 导出':undefined} onClick={()=>onAction(async()=>{await exportParts(job,'pdf',dpi,{includeBitmaps,includeBackground});})}>导出 PDF</button></div>
      <small>PDF 按当前 DPI 换算实际尺寸；含位图时为混合 PDF。</small>
      <small>文字为可编辑文字，编辑需本机安装同名字体</small>
    </div>
    <div className="qe-export-card"><b>完整素材包</b><p>逐件 PNG / 已矢量化 SVG、总稿、合成图与像素放置信息。</p><button className="btn" onClick={()=>run('zip')}>导出素材包 ZIP</button></div>
    </fieldset></section>
  </div>;
}
