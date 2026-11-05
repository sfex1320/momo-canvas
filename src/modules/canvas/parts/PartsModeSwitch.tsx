import {memo} from 'react';
import {IcLayers} from '../../../ui/icons';
import '../quickElements.css';

/** 模式本身兼作标题，两套草稿保持独立。 */
export const PartsModeSwitch=memo(function PartsModeSwitch({mode,busy,onSwitch}:{mode:'parts'|'poster';busy:boolean;onSwitch?:()=>void}) {
  return <nav className="qe-mode-switch" aria-label="元素编辑模式"><IcLayers size={18}/>
    <button type="button" aria-pressed={mode==='parts'} disabled={mode!=='parts'&&(busy||!onSwitch)} onClick={mode!=='parts'?onSwitch:undefined}>拆件重绘</button>
    <button type="button" aria-pressed={mode==='poster'} disabled={mode!=='poster'&&(busy||!onSwitch)} onClick={mode!=='poster'?onSwitch:undefined}>海报精修</button>
  </nav>;
});
