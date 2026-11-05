import type {QuickElementConfig} from '../../../core/types';
import {ModelPicker} from '../../../ui/ModelPicker';
import {PopSelect} from '../../../ui/PopSelect';
import {IcLayers} from '../../../ui/icons';

export const partOptions = (values: [string, string][]) => values.map(([value, label]) => ({value, label, icon: <IcLayers size={14}/>}));

/** 单件与批量共用参数表单，默认模型继续由统一选择器解析。 */
export function PartConfigFields({value, onChange}: {value: QuickElementConfig; onChange: (v: QuickElementConfig) => void}) {
  return <div className="qe-config">
    <label>绘画模型<ModelPicker role="image" value={value.modelId} compact onChange={modelId => onChange({...value, modelId})}/></label>
    <label>输出像素<PopSelect triggerIcon size="sm" value={value.resolution} options={partOptions([['original', '跟随局部原尺寸'], ['2K', '2K 请求'], ['4K', '4K 请求']])}
      onChange={resolution => onChange({...value, resolution: resolution as QuickElementConfig['resolution']})}/></label>
    <label>素材视角<PopSelect triggerIcon size="sm" value={value.view} options={partOptions([['original', '保留原朝向'], ['front', '正面平面稿']])}
      onChange={view => onChange({...value, view: view as QuickElementConfig['view']})}/></label>
    <label>生成质量<PopSelect triggerIcon size="sm" value={value.quality} options={partOptions([['auto', '自动'], ['high', '高'], ['medium', '中'], ['low', '低']])}
      onChange={quality => onChange({...value, quality})}/></label>
  </div>;
}
