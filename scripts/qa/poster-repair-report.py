"""将文件结构、像素约束和人工介入分别报告，不把输出文件数量当作模型成功率。"""
import hashlib,json,re
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFont
import pymupdf
base=Path('.codex/poster-repair-20260926');original=Path('.codex/poster-tripartite-20260926')
out=Path('docs/qa/poster-rebuild/repair-20260926');out.mkdir(parents=True,exist_ok=True)
rows=[]
for n in range(1,21):
    d=base/f'{n:02d}';r=json.loads((d/'receipt.json').read_text(encoding='utf8'));r['manualCalibration']=bool(r.get('calibrations'))
    source=original/f'{n:02d}'/'source.png';r['sourceUnchanged']=hashlib.sha256(source.read_bytes()).hexdigest()==r.get('sourceHash')
    ps=(d/'photoshop-check.txt').read_text(encoding='utf8') if (d/'photoshop-check.txt').exists() else ''
    stamp=re.match(r'PASS (\d+)\|(\d+)\|regenerate-v2',ps);current=(d/'input.psd').stat()
    r['photoshopRoundtrip']=bool(stamp and int(stamp[2])==current.st_size and abs(int(stamp[1])-current.st_mtime*1000)<1100);r['photoshopEvidence']=ps
    r['residualCheck']=json.loads((d/'residual-check.json').read_text(encoding='utf8')) if (d/'residual-check.json').exists() else {'ok':None}
    patches=[]
    for task in sorted([*d.glob('repair-*'),*d.glob('manual-repair')]):
        if not (task/'result.png').exists():continue
        before=np.array(Image.open(task/'source.png').convert('RGBA'));after=np.array(Image.open(task/'result.png').convert('RGBA'));mask=np.array(Image.open(task/'mask.png').convert('L'))
        patches.append({'task':task.name,'outsideMaskExact':bool(np.array_equal(before[mask==0],after[mask==0]))})
    r['repairPatches']=patches
    job=json.loads((d/'job.json').read_text(encoding='utf8'));r['pdfs']=[]
    for filename in ['poster.pdf','MOMO可编辑海报.pdf']:
        path=d/filename
        if path.exists():
            with pymupdf.open(path) as pdf:
                page=pdf[0];expected=job['outputSize'];ratio=page.rect.width/page.rect.height
                valid=len(pdf)==1 and abs(ratio-expected['width']/expected['height'])<.002 and abs(page.rect.width-expected['width']*72/300)<.1 and abs(page.rect.height-expected['height']*72/300)<.1
                r['pdfs'].append({'file':filename,'pageCount':len(pdf),'widthPt':page.rect.width,'heightPt':page.rect.height,'valid':valid})
    if n==20:
        image=np.array(Image.open(d/'photoshop-before.png').convert('RGBA'));r['transparentFractionInPhotoshop']=float(np.mean(image[:,:,3]==0))
    rows.append(r)
report={'samples':20,'reusedQwenSources':True,'candidateExports':sum(r['ok'] for r in rows),'photoshopRoundtrips':sum(r['photoshopRoundtrip'] for r in rows),'nativeTextLayers':sum(r.get('nativeTexts',0) for r in rows),'manualCalibrationCases':sum(r['manualCalibration'] for r in rows),'manualRepairCases':sum(bool(r.get('manualRepairs')) for r in rows),'residualClear':sum(r['residualCheck'].get('ok') is True for r in rows),'residualPending':sum(r['residualCheck'].get('ok') is None for r in rows),'outsideMaskExact':all(p['outsideMaskExact'] for r in rows for p in r['repairPatches']),'repairPatchCount':sum(len(r['repairPatches']) for r in rows),'allSourcesUnchanged':all(r['sourceUnchanged'] for r in rows),'automatic98PercentProven':False,'cases':rows}
(out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',19)
for page in range(4):
    sheet=Image.new('RGB',(1360,1820),'#f5f5f5');draw=ImageDraw.Draw(sheet)
    for x,label in enumerate(['原 Qwen 海报','原图保像素分层合成','排字与补底候选','Photoshop 重新排字后']):draw.text((x*340+8,8),label,font=font,fill='#222222')
    for row,n in enumerate(range(page*5+1,page*5+6)):
        for col,path in enumerate([original/f'{n:02d}'/'source.png',base/f'{n:02d}'/'preserved.png',base/f'{n:02d}'/'candidate.png',base/f'{n:02d}'/'photoshop-before.png']):
            if not path.exists():continue
            im=Image.open(path).convert('RGBA');im.thumbnail((330,325))
            x=col*340+(340-im.width)//2;y=60+row*350
            bg=Image.new('RGBA',im.size,'white');bg.alpha_composite(im);sheet.paste(bg.convert('RGB'),(x,y));draw.text((col*340+6,y-23),f'{n:02d}',font=font,fill='#222222')
    sheet.save(out/f'compare-{page+1}.jpg',quality=92)
print(json.dumps({k:v for k,v in report.items() if k!='cases'},ensure_ascii=False,indent=2))
