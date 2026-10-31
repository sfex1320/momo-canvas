import {PDFDocument} from 'pdf-lib';
import type {PosterJob} from '../types';
import {renderPosterComposite,type PosterRenderer} from './export';
/** 普通交付 PDF 固定外观；可编辑版本由 Photoshop 包保留完整图层与文字。 */
export async function buildPosterPdf(job:PosterJob,dpi:number,renderer?:PosterRenderer){
 if(!Number.isFinite(dpi)||dpi<72||dpi>1200)throw Error('PDF 的 DPI 必须在 72 至 1200 之间');
 const canvas=await renderPosterComposite(job,renderer),pdf=await PDFDocument.create();
 const image=await pdf.embedPng(canvas.toDataURL('image/png'));
 const width=canvas.width*72/dpi,height=canvas.height*72/dpi;
 const page=pdf.addPage([width,height]);page.drawImage(image,{x:0,y:0,width,height});
 pdf.setCreator('MOMO 智能画布');pdf.setTitle('MOMO 海报');
 return pdf.save();
}
