import {createRoot} from 'react-dom/client';
import {LayerEditor} from '../../src/modules/canvas/LayerEditor';
import {useBoard} from '../../src/core/stores/boardStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {useAssets} from '../../src/core/stores/assetStore';
import {DEFAULT_SETTINGS} from '../../src/core/types';
import type {QuickElementJob} from '../../src/core/types';
import * as engine from '../../src/core/quickElements';
import {quickElementReady} from '../../src/core/quickElementRules';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';

if (!import.meta.env.DEV || location.hostname !== '[::1]') throw Error('仅允许独立开发验收来源');
const provider = {id: 'qa', name: '隔离模型', baseUrl: 'http://127.0.0.1:1494/v1', apiKey: 'qa-only',
  models: {image: {protocol: 'openai' as const, models: ['gpt-image-2.5']}, chat: {protocol: 'openai' as const, models: ['gpt-4o']}}};
const canvas = document.createElement('canvas'); canvas.width = 300; canvas.height = 200;
const context = canvas.getContext('2d')!; context.fillStyle = '#f9e2bd'; context.fillRect(0, 0, 300, 200);
context.fillStyle = '#247746'; context.fillRect(30, 30, 90, 100); context.fillStyle = '#af4836'; context.fillRect(180, 60, 80, 80);
const source = canvas.toDataURL('image/png');
const root = createRoot(document.getElementById('root')!); let resetVersion = 0;
function reset() {
  const nodes=[{id:'qa-source',type:'image',position:{x:0,y:0},data:{src:source,status:'done' as const,name:'美陈拆件测试'}}];
  useBoard.setState({activeId:'qa-board',loaded:false,nodes,edges:[],boards:{'qa-board':{meta:{id:'qa-board',name:'快速拆件验收',createdAt:1,updatedAt:1},nodes,edges:[]}},archived:{}});
  useSettings.setState({settings: {...DEFAULT_SETTINGS, models: {providers: [provider], defaults: {image: 'qa::gpt-image-2.5', chat: 'qa::gpt-4o'}}}});
  useAssets.setState({items: [], folders: [], loaded: false});
  useUi.setState({quickElementStep:null,layerEditorMode:'quick'});
  useUi.getState().setLayerEditorNodeId('qa-source');
  root.render(<LayerEditor key={++resetVersion}/>);
}
const job = () => (useBoard.getState().nodes.find(n => n.id === 'qa-source')!.data as {quickElementJob: QuickElementJob}).quickElementJob;
async function seed() {
  const created = await engine.newQuickElements('qa-source', source, new AbortController().signal);
  return engine.editQuickElements(created, {config: {...created.config, resolution: 'original'}, items: ['A', 'B', 'C'].map((id, index) => ({
    id, name: `元素${id}`, role: 'subject', description: '保持形状', box: [.1 + index * .2, .15, .2, .3], selected: true, status: 'idle',
  }))});
}
reset(); document.documentElement.dataset.theme = 'light';
Object.assign(window, {qeQA: {engine, reset, seed, job, useBoard, useUi, useAssets, useSettings, source, quickElementReady}});
import.meta.hot?.dispose(() => root.unmount());
