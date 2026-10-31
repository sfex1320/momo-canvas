import { useMemo, useRef, useState } from 'react';
import { IcCheck, IcChevronD, IcFlow, IcSearch } from './icons';
import { PopLayer } from './PopSelect';
import { buildModelFileTree, searchModelFiles, type ModelFileItem } from './modelFileTree';

/** 文件夹逐级选择与搜索共用一套 ComfyUI 原始模型名；搜索不触碰实际文件。 */
export function ModelFileSelect({ value, options, label, onChange, up }: {
  value: string;
  options: string[];
  label: string;
  onChange: (value: string) => void;
  up?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [folder, setFolder] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const anchorRef = useRef<HTMLDivElement>(null);
  const tree = useMemo(() => buildModelFileTree(options), [options]);
  const current = useMemo(() => {
    let items: ModelFileItem[] = tree;
    for (const name of folder) items = items.find(item => item.name === name && !item.value)?.children ?? [];
    return items;
  }, [tree, folder]);
  const results = useMemo(() => searchModelFiles(options, query).slice(0, 200), [options, query]);
  const close = () => { setOpen(false); setFolder([]); setQuery(''); };
  const pick = (next: string) => { onChange(next); close(); };
  const valueParts = value.split(/[\\/]/);
  const showName = valueParts[valueParts.length - 1] || '请选择…';
  const available = !value || options.includes(value);
  return <div className="pop-wrap cf-model-picker nodrag" ref={anchorRef}>
    <button type="button" className={`pop-trigger${open ? ' open' : ''}`} title={value || label} aria-label={label}
      onClick={() => { if (open) close(); else setOpen(true); }}>
      <span className="pt-ic"><IcFlow size={14} /></span>
      <span className={`pt-label${value ? '' : ' ph'}`}>{showName}</span>
      <IcChevronD size={13} />
    </button>
    {open ? <PopLayer anchorRef={anchorRef} onClose={close} up={up} className="cf-model-layer">
      <div className="cf-model-head">
        <span>{label}</span>
        <div className="cf-model-search"><IcSearch size={14} /><input autoFocus type="search" aria-label="搜索模型文件"
          placeholder="搜索模型名或路径…" value={query} onChange={event => setQuery(event.target.value)} /></div>
      </div>
      {!available ? <div className="cf-model-empty" role="status">当前值未出现在 ComfyUI 模型列表；请检查文件夹登记并重启 ComfyUI。</div> : null}
      {!query ? <div className="cf-model-breadcrumb">
        <button type="button" onClick={() => setFolder([])}>全部文件夹</button>
        {folder.map((name, index) => <span key={`${name}:${index}`}> / <button type="button" onClick={() => setFolder(folder.slice(0, index + 1))}>{name}</button></span>)}
      </div> : null}
      <div className="pop-list" role="listbox" aria-label={`${label}选项`}>
        {query ? results.map(item => <button type="button" className={`pop-item${item.value === value ? ' on' : ''}`} key={item.value} onClick={() => pick(item.value)}>
          <span className="pi-text"><span className="pi-label">{item.name}</span><span className="pi-desc">{item.folder || '根目录'}</span></span>
          {item.value === value ? <IcCheck size={15} /> : null}
        </button>) : current.map(item => <button type="button" className={`pop-item${item.value === value ? ' on' : ''}`} key={`${item.name}:${item.value ?? 'dir'}`}
          onClick={() => item.value ? pick(item.value) : setFolder([...folder, item.name])}>
          <span className="pi-text"><span className="pi-label">{item.name}</span>{item.children.length ? <span className="pi-desc">{item.children.length} 项</span> : null}</span>
          {item.children.length ? <span aria-hidden="true">›</span> : item.value === value ? <IcCheck size={15} /> : null}
        </button>)}
        {query && !results.length ? <div className="cf-model-empty">没有找到匹配的模型</div> : null}
      </div>
      {query && results.length >= 200 ? <div className="cf-model-empty">结果较多，请输入更具体的关键词</div> : null}
    </PopLayer> : null}
  </div>;
}
