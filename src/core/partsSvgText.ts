import type {PosterText} from './types';
import {textData,textRuns} from './poster/export';

const xml=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
/** PSD 与 SVG 共用基线矩阵；竖排显式定位每字，不依赖 writing-mode。 */
export function partSvgText(text:PosterText) {
  const matrix=textData(text).transform!,family=text.fontFamily?.trim()||text.fontPostScriptName;
  if(!family||![...matrix,text.fontSizePx,text.lineHeightPx,text.letterSpacingPx].every(Number.isFinite)||text.fontSizePx<=0||text.lineHeightPx<=0)throw Error('SVG 文字字体或尺寸无效');
  if(!/^#[\da-f]{6}$/i.test(text.color)||!['left','center','right'].includes(text.align))throw Error('SVG 文字颜色或对齐无效');
  const font='"'+family.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"',anchor={left:'start',center:'middle',right:'end'}[text.align];
  const vertical=text.orientation==='vertical';
  const spans=vertical?textRuns(text).map(run=>`<tspan x="${run.x}" y="${run.y}">${xml(run.text)}</tspan>`).join(''):
    text.confirmedText.replace(/\r\n?/g,'\n').split('\n').map((line,i)=>`<tspan x="0" y="${i?(i-1)*text.lineHeightPx:0}" dy="${i?text.lineHeightPx:0}">${xml(line)}</tspan>`).join('');
  return `<text transform="matrix(${matrix.join(' ')})" font-family="${xml(font)}" font-size="${text.fontSizePx}" font-weight="${xml(String(text.fontWeight??400))}" font-style="${xml(text.fontStyle??'normal')}" fill="${text.color}" text-anchor="${anchor}" letter-spacing="${vertical?0:text.letterSpacingPx}" xml:space="preserve" style="white-space:pre">${spans}</text>`;
}
