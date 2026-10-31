import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ModelFileSelect } from '../../src/ui/ModelFileSelect';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';

const values = [
  '2.FLUX\\NSFW\\first.safetensors',
  '2.FLUX\\NSFW\\second.safetensors',
  '2.FLUX\\details\\third.safetensors',
  'Qwen\\portrait.safetensors',
];
declare global { interface Window { __modelBrowser: { current: string } } }
function Fixture() {
  const [value, setValue] = useState('');
  window.__modelBrowser = { current: value };
  return <div style={{ padding: 32, width: 360 }}><ModelFileSelect label="LoRA 文件" value={value} options={values} onChange={setValue} /></div>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
