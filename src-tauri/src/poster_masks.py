"""海报原尺寸蒙版与软效果；只读已有 SAM 权重，CPU 执行，不下载模型。"""
import base64,io,sys
from pathlib import Path

def poster_image(value):
    from PIL import Image
    im=Image.open(io.BytesIO(base64.b64decode(value.split(',',1)[-1],validate=True)))
    if im.width*im.height>24_000_000 or max(im.size)>8192:raise ValueError('海报超过安全像素上限')
    return im.convert('RGBA')

def poster_png(im):
    s=io.BytesIO();im.save(s,format='PNG');return 'data:image/png;base64,'+base64.b64encode(s.getvalue()).decode()

def poster_box(layer,w,h):
    import numpy as np
    b=np.asarray(layer['box'],dtype=float)
    if b.shape!=(4,) or not np.isfinite(b).all() or (b<0).any() or (b>1).any() or b[2]<=0 or b[3]<=0 or b[0]+b[2]>1.0001 or b[1]+b[3]>1.0001:raise ValueError('元素范围必须在画布内')
    return (max(0,int(b[0]*w)),max(0,int(b[1]*h)),min(w,int((b[0]+b[2])*w+.5)),min(h,int((b[1]+b[3])*h+.5)))

def poster_points(layer,key,w,h):
    import numpy as np
    p=np.asarray(layer.get(key,[]),dtype=float).reshape(-1,2)
    if len(p)>32 or not np.isfinite(p).all() or (p<0).any() or (p>1).any():raise ValueError('视觉标记坐标无效')
    return p*np.array([w-1,h-1])

def poster_sam():
    import torch
    from sam2.build_sam import build_sam2
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    names=[('sam2.1_hiera_small.pt','configs/sam2.1/sam2.1_hiera_s.yaml'),('sam2.1_hiera_base_plus.pt','configs/sam2.1/sam2.1_hiera_b+.yaml'),('sam2.1_hiera_tiny.pt','configs/sam2.1/sam2.1_hiera_t.yaml')]
    for parent in list(Path(sys.executable).parents)[:4]:
        for rel in ['ComfyUI/models/sams','ComfyUI/models/sam2','models/sams','models/sam2']:
            for name,config in names:
                file=parent/rel/name
                if file.is_file():
                    torch.set_num_threads(6)
                    return SAM2ImagePredictor(build_sam2(config,str(file),device='cpu',apply_postprocessing=False)),name
    raise ValueError('当前 Python 附近没有已有 SAM 2.1 权重；可切换 CPU 蒙版或在生产工具中选择 ComfyUI Python')

def poster_background_seed(rgb,mask):
    import cv2,numpy as np
    h,w=mask.shape;scale=min(1,768/max(w,h));size=(max(8,round(w*scale)),max(8,round(h*scale)))
    a=cv2.resize(rgb,size).astype('float32');m=cv2.resize(mask.astype('uint8'),size,interpolation=cv2.INTER_NEAREST)>0
    valid_rows=[];x=np.arange(size[0]);y=np.arange(size[1])
    for row in range(size[1]):
        good=~m[row]
        if good.sum()<2:continue
        valid_rows.append(row)
        for c in range(3):a[row,:,c]=np.interp(x,x[good],a[row,good,c])
    if not valid_rows:raise ValueError('去除范围覆盖整个背景，请缩小光效框或对象范围')
    for col in range(size[0]):
        for c in range(3):a[:,col,c]=np.interp(y,valid_rows,a[valid_rows,col,c])
    filled=cv2.resize(cv2.GaussianBlur(a,(0,0),2),(w,h))
    return np.where(mask[:,:,None],filled,rgb).clip(0,255).astype('uint8')

def segment_poster(p):
    import cv2,numpy as np
    from PIL import Image
    original=poster_image(p['image']);a=np.array(original);rgb=a[:,:,:3];h,w=a.shape[:2]
    engine=p.get('engine','sam2');plan=p.get('plan',[])
    if engine not in ['sam2','grabcut'] or not 2<=len(plan)<=16:raise ValueError('请选择有效分割方式与分层计划')
    predictor=None;model='OpenCV GrabCut';warnings=[]
    if engine=='sam2':
        import torch
        predictor,model=poster_sam()
        with torch.inference_mode():predictor.set_image(rgb)
    objects=[l for l in plan if l['role'] not in ['text','background'] and not l.get('effect')]
    if not objects:raise ValueError('计划中没有实体元素')
    textmask=np.zeros((h,w),np.uint8);text_layers=[]
    for i,t in enumerate(p.get('texts',[])):
        box=t.get('sourceBox')
        if not box:continue
        x,y,tw,th=box;poly=t.get('sourcePolygon') or [[x,y],[x+tw,y],[x+tw,y+th],[x,y+th]]
        region=np.zeros((h,w),np.uint8);cv2.fillPoly(region,[np.round(poly).astype('int32')],255)
        # 保留高频字形像素，不把整块矩形底色作为文字层；需人工复核透视/艺术字。
        blur=cv2.medianBlur(rgb,max(5,min(81,int(max(tw,th)/8)//2*2+1)))
        gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype('float32');smooth=cv2.cvtColor(blur,cv2.COLOR_RGB2GRAY).astype('float32')
        samples=gray[region>0]
        if not len(samples):continue
        low,mid,high=np.percentile(samples,[2,50,98]);polarity=-1 if mid-low>high-mid else 1
        # 深字只取暗笔画、浅字只取亮笔画，避免把穿过文字框的异色光环搬进字层。
        glyph=(((gray-smooth)*polarity>12)&(region>0)).astype('uint8')*255
        glyph=cv2.dilate(glyph,np.ones((3,3),np.uint8));glyph[region==0]=0;textmask=np.maximum(textmask,glyph)
        layer=a.copy();layer[:,:,3]=np.minimum(a[:,:,3],glyph)
        text_layers.append({'id':'original-'+t['id'],'name':'原文字 · '+t.get('confirmedText',''),'role':'text','sourceTextId':t['id'],'src':poster_png(Image.fromarray(layer))})
    layers=[];owned=np.zeros((h,w),bool);combined=np.zeros((h,w),np.uint8)
    for l in objects:
        x0,y0,x1,y1=poster_box(l,w,h);positive=poster_points(l,'positivePoints',w,h);negative=poster_points(l,'negativePoints',w,h)
        rect=np.zeros((h,w),np.uint8);rect[y0:y1,x0:x1]=1
        if predictor:
            with torch.inference_mode():
                points=np.concatenate([positive,negative]);labels=np.array([1]*len(positive)+[0]*len(negative))
                masks,scores,_=predictor.predict(box=np.array([x0,y0,x1,y1]),point_coords=points if len(points) else None,point_labels=labels if len(points) else None,multimask_output=True)
                masks=masks.astype(bool)
                def score(m,s):
                    recall=np.mean([m[min(h-1,int(y)),min(w-1,int(x))] for x,y in positive]) if len(positive) else 1
                    leak=(m&(rect==0)).sum()/max(1,m.sum());return recall*2+s*.2-leak*3
                best=max(range(len(masks)),key=lambda i:score(masks[i],scores[i]));selected=masks[best].copy()
                # 对漏掉的附属部位补一次点提示，拒绝大范围背景候选。
                for x,y in positive:
                    if selected[int(y),int(x)]:continue
                    extra,ss,_=predictor.predict(point_coords=np.array([[x,y]]),point_labels=np.array([1]),box=np.array([x0,y0,x1,y1]),multimask_output=True)
                    extra=extra.astype(bool)
                    possible=[m for m in extra if m.sum()<rect.sum()*.8 and (m&(rect==0)).sum()<max(4,m.sum()*.04)]
                    if possible:selected|=min(possible,key=lambda m:m.sum())
                selected&=rect.astype(bool)
        else:selected=rect.astype(bool)
        # 缩略图优化只用于蒙版，最终 RGB 保持原尺寸，不让另一个物件占有同一像素。
        factor=min(1,1024/max(w,h));sw,sh=max(8,round(w*factor)),max(8,round(h*factor));small=cv2.resize(rgb,(sw,sh))
        mask=np.where(cv2.resize(selected.astype('uint8'),(sw,sh),interpolation=cv2.INTER_NEAREST)>0,cv2.GC_PR_FGD,cv2.GC_PR_BGD).astype('uint8')
        outside=cv2.resize(rect,(sw,sh),interpolation=cv2.INTER_NEAREST)==0;mask[outside]=cv2.GC_BGD
        if predictor:mask[cv2.erode((mask==cv2.GC_PR_FGD).astype('uint8'),np.ones((3,3),np.uint8))>0]=cv2.GC_FGD
        for pts,label in [(negative,cv2.GC_BGD),(positive,cv2.GC_FGD)]:
            for x,y in pts:cv2.circle(mask,(min(sw-1,int(x*factor)),min(sh-1,int(y*factor))),2,int(label),-1)
        try:cv2.grabCut(small,mask,None,np.zeros((1,65)),np.zeros((1,65)),3,cv2.GC_INIT_WITH_MASK)
        except cv2.error:raise ValueError('蒙版缺少有效前景/背景标记，请校准元素范围') from None
        alpha=cv2.resize(np.where((mask==1)|(mask==3),255,0).astype('uint8'),(w,h),interpolation=cv2.INTER_LINEAR)
        alpha[rect==0]=0;alpha[textmask>0]=0;alpha[owned]=0
        count,components,stats,_=cv2.connectedComponentsWithStats((alpha>0).astype('uint8'))
        if count>1:
            threshold=max(4,stats[1:,cv2.CC_STAT_AREA].max()*.001)
            keep=np.zeros(count,bool);keep[1:]=stats[1:,cv2.CC_STAT_AREA]>=threshold;alpha[~keep[components]]=0
        owned|=alpha>0;combined=np.maximum(combined,alpha)
        if (alpha>127).sum()<4:raise ValueError('「'+l['name']+'」没有有效实体，请校准范围或标记')
        layer=a.copy();layer[:,:,3]=np.minimum(a[:,:,3],alpha)
        layers.append({k:v for k,v in {'id':l['id'],'name':l['name'],'role':l['role'],'productId':l.get('productId'),'attachments':l.get('attachments'),'src':poster_png(Image.fromarray(layer))}.items() if v is not None})
    hole=cv2.dilate(np.maximum(combined,textmask),np.ones((15,15),np.uint8))>0
    for l in plan:
        if l.get('effect'):
            x0,y0,x1,y1=poster_box(l,w,h);hole[y0:y1,x0:x1]=True
    seed=poster_background_seed(rgb,hole)
    occupied=a.copy();occupied[:,:,3]=np.maximum(combined,textmask)
    warnings.append('实体蒙版保留原像素；遮挡缺口、透明材质和字形仍须审阅。内部缩略计算不等于原生4K边缘验收。')
    return {'layers':layers+text_layers,'backgroundSeed':poster_png(Image.fromarray(seed)),'occupied':poster_png(Image.fromarray(occupied)),'engine':engine,'model':model,'warnings':warnings}

def extract_effects(p):
    import cv2,numpy as np
    from PIL import Image
    original=poster_image(p['image']);background=poster_image(p['background']);occupied=poster_image(p['occupied'])
    if original.size!=background.size or original.size!=occupied.size:raise ValueError('光效计算必须使用同尺寸原图、背景和实体蒙版')
    s=np.array(original)[:,:,:3].astype('float32')/255;b=np.array(background)[:,:,:3].astype('float32')/255;h,w=s.shape[:2]
    holes=np.array(occupied)[:,:,3]>8;delta=s-b
    # 在低分辨率连续场上补光，而非逐像素取最近边缘，避免把产品轮廓留在光晕里。
    scale=min(1,512/max(w,h));size=(max(8,round(w*scale)),max(8,round(h*scale)))
    small=cv2.resize(delta,size);missing=cv2.resize(holes.astype('uint8'),size,interpolation=cv2.INTER_NEAREST)*255
    interpolated=np.stack([cv2.inpaint(small[:,:,c].copy(),missing,3,cv2.INPAINT_NS) for c in range(3)],axis=2)
    filled=delta.copy();field=cv2.resize(interpolated,(w,h));filled[holes]=field[holes]
    layers=[];claimed=np.zeros((h,w),bool)
    for l in sorted(p.get('plan',[]),key=lambda l: {'reflection':0,'shadow':1,'glow':2}.get(l.get('effect'),3)):
        kind=l.get('effect')
        if kind not in ['shadow','glow','reflection']:continue
        x0,y0,x1,y1=poster_box(l,w,h)
        # 视觉框是粗定位；向外留软过渡，不能沿框硬裁出矩形灯片。
        margin=round(min(x1-x0,y1-y0)*(.2 if kind!='reflection' else .03))
        x0=max(0,x0-margin);y0=max(0,y0-margin);x1=min(w,x1+margin);y1=min(h,y1+margin)
        region=np.zeros((h,w),np.uint8);region[y0:y1,x0:x1]=1
        distance=cv2.distanceTransform(np.pad(region,1),cv2.DIST_L2,3)[1:-1,1:-1]
        edge=max(8,min(x1-x0,y1-y0)*.18);feather=np.clip(distance/edge,0,1);feather=feather*feather*(3-2*feather)
        border=(region>0)&(distance<max(3,edge*.15))&(~holes)
        drift=np.median(delta[border],axis=0) if border.sum()>16 else np.zeros(3)
        d=filled-drift
        if kind=='shadow':
            alpha=np.clip(-d.mean(axis=2)/np.maximum(b.mean(axis=2),.01),0,1);color=np.zeros_like(b)
        else:
            d=np.maximum(d,0) if kind=='glow' else d
            alpha=np.maximum(np.max(np.maximum(d,0)/np.maximum(1-b,.001),axis=2),np.max(np.maximum(-d,0)/np.maximum(b,.001),axis=2)).clip(0,1)
            color=np.clip(b+d/np.maximum(alpha[:,:,None],.0001),0,1)
        alpha=alpha*feather;alpha[claimed]=0;alpha[alpha<.008]=0;claimed|=alpha>0
        rgba=np.dstack([(color*255).round().astype('uint8'),(alpha*255).round().astype('uint8')])
        layers.append({k:v for k,v in {'id':l['id'],'name':l['name'],'role':'decoration','effect':kind,'productId':l.get('productId'),'src':poster_png(Image.fromarray(rgba))}.items() if v is not None})
    return {'layers':layers,'warnings':['光效由原图与干净背景估计，遮挡处为推断；更换背景后必须复核色差、形态与强度。']}
