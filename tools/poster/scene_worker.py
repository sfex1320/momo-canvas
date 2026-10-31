"""视觉语义提供范围，本地像素细化棱线与遮挡。仅在固定任务目录工作。"""
import json
import base64
import io
import os
from pathlib import Path
import cv2
import numpy as np
from PIL import Image

_predictor=None
_image_key=None
def refine_path(mask,path):
    """沿已有路线法线寻找真实路肩，校准中心与两侧宽度，避免跳到邻近支路。"""
    h,w=mask.shape;scale=np.array([w,h]);samples=[]
    for i in range(len(path)-1):
        a,b=path[i],path[i+1];p0=np.array(a['p'])*scale;p1=np.array(a.get('out',a['p']))*scale;p2=np.array(b.get('in',b['p']))*scale;p3=np.array(b['p'])*scale
        for t in np.linspace(0,1,7,endpoint=i==len(path)-2):
            p=(1-t)**3*p0+3*(1-t)**2*t*p1+3*(1-t)*t*t*p2+t**3*p3
            d=3*(1-t)**2*(p1-p0)+6*(1-t)*t*(p2-p1)+3*t*t*(p3-p2)
            if np.linalg.norm(d)<.01:d=p3-p0
            if np.linalg.norm(d)<.01:continue
            normal=np.array([-d[1],d[0]])/np.linalg.norm(d);radius=min(max(w,h)*.2,max(8,(a['left']+a['right'])*w))
            offsets=np.arange(-radius,radius+1);coords=p[None,:]+offsets[:,None]*normal
            xy=np.rint(coords).astype(int);valid=(xy[:,0]>=0)&(xy[:,0]<w)&(xy[:,1]>=0)&(xy[:,1]<h);hit=np.zeros(len(xy),bool);hit[valid]=mask[xy[valid,1],xy[valid,0]]>128
            runs=np.where(np.diff(np.r_[False,hit,False]))[0].reshape(-1,2)
            if not len(runs):continue
            start,end=min(runs,key=lambda r:abs((offsets[r[0]]+offsets[r[1]-1])/2))
            if end-start<3:continue
            center=p+normal*(offsets[start]+offsets[end-1])/2;width=(end-start-1)/2/w
            if not samples or np.linalg.norm(center-samples[-1][0])>2:samples.append((center,width))
    if len(samples)<2:return path
    if len(samples)>48:samples=[samples[i] for i in np.linspace(0,len(samples)-1,48).astype(int)]
    output=[]
    for i,(p,width) in enumerate(samples):
        tangent=(samples[min(i+1,len(samples)-1)][0]-samples[max(0,i-1)][0])/6
        output.append({'p':np.clip(p/scale,0,1).tolist(),'in':np.clip((p-tangent)/scale,0,1).tolist(),'out':np.clip((p+tangent)/scale,0,1).tolist(),'left':width,'right':width})
    return output
def sam_mask(image,region,checkpoint):
    global _predictor,_image_key
    import hashlib
    import torch
    from sam2.build_sam import build_sam2
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    torch.set_num_threads(6)
    if _predictor is None:_predictor=SAM2ImagePredictor(build_sam2('configs/sam2.1/sam2.1_hiera_s.yaml',str(checkpoint),device='cpu',apply_postprocessing=False))
    key=hashlib.sha256(image.tobytes()).digest()
    if key!=_image_key:_predictor.set_image(image);_image_key=key
    scale=np.array([image.shape[1],image.shape[0]])
    positive=region.get('positivePoints') or [np.mean(region['polygon'],axis=0).tolist()]
    negative=region.get('negativePoints') or []
    coords=points(positive+negative,scale);labels=np.array([1]*len(positive)+[0]*len(negative))
    prior_points=points(region['polygon'],scale)
    lo=np.maximum(0,prior_points.min(axis=0)-scale*.035);hi=np.minimum(scale-1,prior_points.max(axis=0)+scale*.035)
    box=np.r_[lo,hi]
    with torch.inference_mode():masks,scores,_=_predictor.predict(point_coords=coords,point_labels=labels,box=box,multimask_output=True)
    prior=np.zeros(image.shape[:2],np.uint8);cv2.fillPoly(prior,[points(region['polygon'],scale).astype(np.int32)],1)
    def rank(candidates,confidence):
        rankings=[]
        for mask,score in zip(candidates,confidence):
            mask=mask>0
            intersection=np.count_nonzero(mask & (prior>0));union=np.count_nonzero(mask | (prior>0))
            coverage=intersection/max(1,np.count_nonzero(prior));precision=intersection/max(1,np.count_nonzero(mask))
            rankings.append(float(score)+.4*intersection/max(1,union)+.2*coverage if precision>.25 and coverage>.12 else -10)
        return rankings
    rankings=rank(masks,scores)
    # 细窄棱面可能被粗框压制，只重算一次解码器，不重新加载模型或图像编码。
    if max(rankings)<0:
        with torch.inference_mode():masks,scores,_=_predictor.predict(point_coords=coords,point_labels=labels,multimask_output=True)
        rankings=rank(masks,scores)
    chosen=masks[int(np.argmax(rankings))].astype(np.uint8)*255
    components,labels_map,stats,_=cv2.connectedComponentsWithStats(chosen,8)
    if components>1:
        largest=stats[1:,cv2.CC_STAT_AREA].max();keep=np.where(stats[:,cv2.CC_STAT_AREA]>=max(12,largest*.002))[0];keep=keep[keep!=0]
        chosen=np.where(np.isin(labels_map,keep),255,0).astype(np.uint8)
    if max(rankings)<0:raise ValueError('分割候选与目标面不匹配，保留原区域')
    return chosen

def quad_from_mask(mask,old,tabletop=False,image=None):
    contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    contour=max(contours,key=cv2.contourArea);x,y,w,h=cv2.boundingRect(contour)
    segments=cv2.HoughLinesP(cv2.Canny(mask,80,160),1,np.pi/720,threshold=15 if tabletop else 35,minLineLength=max(15,max(w,h)*(.035 if tabletop else .1)),maxLineGap=12)
    if segments is None:return old,0
    lines=[];count=0
    for i in range(4):
        a,b=old[i],old[(i+1)%4];d=b-a;u=d/np.linalg.norm(d);n=np.array([-u[1],u[0]])
        candidates=[]
        active=segments
        if tabletop and i==2 and image is not None:
            active=cv2.createLineSegmentDetector().detect(cv2.cvtColor(image,cv2.COLOR_RGB2GRAY))[0]
        for segment in active[:,0,:].reshape(-1,2,2) if active is not None else []:
            # 图像裁切边不是实体棱线，不能把有透视的墙面吸到屏幕边上。
            if any(np.all(segment[:,axis]<2) or np.all(segment[:,axis]>mask.shape[1-axis]-3) for axis in (0,1)):continue
            middle=segment.mean(axis=0);sd=segment[1]-segment[0];length=np.linalg.norm(sd)
            if length<max(w,h)*(.035 if tabletop else .08):continue
            if tabletop and i%2:
                if abs(sd[1])/length<.25:continue
            elif abs(np.dot(sd/length,u))<.85:continue
            boundary=[middle[1]<y+h*.17,middle[0]>x+w*.83,middle[1]>y+h*.83,middle[0]<x+w*.17][i]
            if tabletop and i==2:boundary=abs(middle[1]-a[1])<h*.3 and x<middle[0]<x+w and abs(sd[1])/length<.08
            if not boundary:continue
            candidates.append((length/(1+abs(np.dot(middle-a,n))*(.12 if tabletop and i==2 else 1/max(w,h))),segment))
        if candidates:
            segment=max(candidates,key=lambda t:t[0])[1];d=segment[1]-segment[0];n=np.array([-d[1],d[0]])/np.linalg.norm(d);origin=segment[0];count+=1
        else:
            # 被家具遮住的棱线只延续原消失方向，平移到可见像素外侧；不会伪造精确底边。
            origin=a
        lines.append((n,np.dot(n,origin)))
    result=[]
    for i in range(4):
        matrix=np.array([lines[(i-1)%4][0],lines[i][0]])
        if abs(np.linalg.det(matrix))<.02:return old,0
        result.append(np.linalg.solve(matrix,[lines[(i-1)%4][1],lines[i][1]]))
    result=np.array(result)
    if np.any(result < -2*np.array([mask.shape[1],mask.shape[0]])) or np.any(result > 3*np.array([mask.shape[1],mask.shape[0]])):return old,0
    if not cv2.isContourConvex(result.astype(np.float32)):return old,0
    return result,count

def wall_perspective(image,mask,old,semantic):
    """用墙附近多条结构线共同估计消失点；可见蒙版不充当透视四角。

    家具平行线仅提供方向估计，不声称找到了被遮挡的墙脚/顶边。
    缺少独立线族、候选分歧或人工四角时由调用方保留原结果。
    """
    if not any(word in semantic.lower() for word in ['墙','wall']):return old,0
    ys,xs=np.nonzero(mask>127)
    if len(xs)<100:return old,0
    h,w=mask.shape;x0,x1=float(xs.min()),float(xs.max());y0,y1=float(ys.min()),float(ys.max());width=x1-x0;height=y1-y0
    if width<w*.12 or height<h*.12:return old,0
    # 完整可见且已有四条实体棱线的平面无需借邻近物体推断。
    if old is not None and min(x0,y0,w-1-x1,h-1-y1)>4:return old,0
    detected=cv2.createLineSegmentDetector().detect(cv2.cvtColor(image,cv2.COLOR_RGB2GRAY))[0]
    if detected is None:return old,0
    edge=cv2.Canny(mask,80,160);distance=cv2.distanceTransform(255-edge,cv2.DIST_L2,3)
    lines=[]
    for s in detected[:,0,:].reshape(-1,2,2):
        a,b=s;d=b-a;length=np.linalg.norm(d);mid=(a+b)/2
        if length<max(35,width*.17) or abs(d[1])>abs(d[0])*.65:continue
        if min(a[0],b[0])<x0-width*.04 or max(a[0],b[0])>x1+width*.04 or mid[1]<y0+height*.12 or mid[1]>min(h-3,y1+height*.16):continue
        # 裁切线和图像上的水平印刷纹理不作为倾斜墙面的结构证据。
        if abs(d[1])/length<.045:continue
        n=np.array([-d[1],d[0]])/length;c=float(n@a)
        samples=np.rint(a[None,:]+np.linspace(.1,.9,9)[:,None]*d).astype(int)
        near=float(np.median(distance[np.clip(samples[:,1],0,h-1),np.clip(samples[:,0],0,w-1)]))<max(5,width*.018)
        lines.append((n,c,mid,length,near))
    lines=sorted(lines,key=lambda a:-a[3])[:48]
    candidates=[]
    for i,a in enumerate(lines):
        for b in lines[i+1:]:
            matrix=np.array([a[0],b[0]])
            if abs(np.linalg.det(matrix))<.012:continue
            v=np.linalg.solve(matrix,[a[1],b[1]])
            if x0-width*.2<v[0]<x1+width*.2 or np.linalg.norm(v-[w/2,h/2])>max(w,h)*15:continue
            support=[l for l in lines if abs(l[0]@v-l[1])/max(1,np.linalg.norm(v-l[2]))<.008]
            if len(support)<3 or not any(l[4] for l in support):continue
            # 同一条边被 LSD 分成多段，不可冒充多条独立平行结构线。
            levels=sorted((l[1]-l[0][0]*(x0+x1)/2)/l[0][1] for l in support)
            distinct=[levels[0]]
            for level in levels[1:]:
                if level-distinct[-1]>max(8,height*.025):distinct.append(level)
            if len(distinct)<3 or distinct[-1]-distinct[0]<height*.1:continue
            candidates.append((sum(l[3] for l in support),v,len(distinct)))
    if not candidates:return old,0
    candidates.sort(key=lambda t:-t[0]);score,v,count=candidates[0]
    # 强证据存在相互矛盾的消失方向时不自动采用。
    for other_score,other,_ in candidates[1:]:
        if other_score<score*.85:break
        center=np.array([(x0+x1)/2,(y0+y1)/2]);a=v-center;b=other-center
        if abs(np.cross(a,b))/(np.linalg.norm(a)*np.linalg.norm(b))>.08:return old,0
    # 沿共同消失方向覆盖可见墙面，允许支撑面延伸到画外。
    slopes=(ys-v[1])/(xs-v[0]);lo,hi=float(slopes.min()),float(slopes.max())
    left=sorted([v[1]+lo*(x0-v[0]),v[1]+hi*(x0-v[0])]);right=sorted([v[1]+lo*(x1-v[0]),v[1]+hi*(x1-v[0])])
    q=np.array([[x0,left[0]-1],[x1,right[0]-1],[x1,right[1]+1],[x0,left[1]+1]])
    if not cv2.isContourConvex(q.astype(np.float32)) or np.any(q < -2*np.array([w,h])) or np.any(q > 3*np.array([w,h])):return old,0
    # 支撑平面不是物理尺寸；局部严重俯仰（竖线不竖直）需要模型给出竖向消失点。
    if old is not None and max(abs(old[0,0]-old[3,0]),abs(old[1,0]-old[2,0]))>width*.06:return old,0
    return q,count

def points(value, scale, extended=False):
    p=np.asarray(value,dtype=np.float64)
    if p.ndim!=2 or p.shape[1]!=2 or len(p)<1 or len(p)>4096 or not np.isfinite(p).all() or p.min()<(-2 if extended else 0) or p.max()>(3 if extended else 1):
        raise ValueError('平面坐标无效')
    return p*scale

def snap_quad(image, q, wide=False):
    h,w=image.shape[:2];gray=cv2.cvtColor(image,cv2.COLOR_RGB2GRAY)
    segments=cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD).detect(gray)[0]
    if segments is None:return q,0
    segments=segments[:,0,:].reshape(-1,2,2);lines=[];count=0
    for i in range(4):
        a,b=q[i],q[(i+1)%4];d=b-a;length=np.linalg.norm(d);unit=d/length;normal=np.array([-unit[1],unit[0]])
        candidates=[]
        for s in segments:
            sd=s[1]-s[0];sl=np.linalg.norm(sd)
            if sl<max(9,length*.1) or abs(np.dot(sd/sl,unit))<(.45 if wide and i%2 else .985):continue
            middle=s.mean(axis=0);offset=abs(np.dot(middle-a,normal));along=np.dot(middle-a,unit)
            if offset>(max(w,h)*.1 if wide else min(max(w,h)*.035,length*.15)) or along<-.3*length or along>1.3*length:continue
            candidates.append((sl/(1+offset*.1),s))
        if candidates:
            chosen=max(candidates,key=lambda v:v[0])[1];origin=chosen[0];direction=chosen[1]-chosen[0];count+=1
        else:origin=a;direction=d
        n=np.array([-direction[1],direction[0]]);n/=np.linalg.norm(n);lines.append((n,np.dot(n,origin)))
    result=[]
    for i in range(4):
        m=np.array([lines[(i-1)%4][0],lines[i][0]])
        if abs(np.linalg.det(m))<.05:return q,0
        result.append(np.linalg.solve(m,[lines[(i-1)%4][1],lines[i][1]]))
    result=np.array(result)
    if np.linalg.norm(result-q,axis=1).max()>max(w,h)*(.16 if wide else .07):return q,0
    if not cv2.isContourConvex(result.astype(np.float32)):return q,0
    return result,count

def refine(image, region):
    cv2.setNumThreads(4)
    cv2.setRNGSeed(20260926)
    h,w=image.shape[:2];scale=np.array([w,h]);polygon=points(region['polygon'],scale)
    if len(polygon)<3:raise ValueError('可见轮廓不足三个点')
    quad=points(region['quad'],scale,True) if region.get('quad') else None
    if quad is not None and len(quad)!=4:raise ValueError('平面需要四角')
    checkpoint=Path(os.environ.get('MOMO_POSTER_MODELS',''))/'sam2.1_hiera_small.pt'
    if checkpoint.is_file():
        mask=sam_mask(image,region,checkpoint)
        tabletop=any(word in str(region.get('semantic',''))+str(region.get('name','')) for word in ['桌','台面','table'])
        if tabletop and quad is not None:
            band=mask.copy();bottom=int(quad[:,1].max()+np.ptp(quad[:,1])*.2);band[max(0,bottom):]=0
            snapped,count=quad_from_mask(band,quad,True,image)
        else:snapped,count=quad_from_mask(mask,quad) if quad is not None else (None,0)
        perspective_evidence=0
        if not region.get('manual'):
            estimated,perspective_evidence=wall_perspective(image,mask,snapped,str(region.get('semantic',''))+str(region.get('name','')))
            if perspective_evidence:snapped=estimated
        if tabletop and snapped is not None:
            plane=np.zeros_like(mask);cv2.fillPoly(plane,[snapped.astype(np.int32)],255);mask[plane==0]=0
        fraction=float(np.count_nonzero(mask))/mask.size
        if fraction<.0003:raise ValueError('分割结果过小，未采用')
        return mask,{'quad':(snapped/scale).tolist() if snapped is not None else None,'method':'SAM 2.1 Small CPU + '+(f'结构消失方向估计（{perspective_evidence} 条独立线）' if perspective_evidence else '像素棱线'),'snappedEdges':count,'visibleFraction':fraction}
    snapped,count=snap_quad(image,quad) if quad is not None else (None,0)
    original=np.zeros((h,w),np.uint8);cv2.fillPoly(original,[polygon.astype(np.int32)],255)
    for hole in region.get('holes',[]):cv2.fillPoly(original,[points(hole,scale).astype(np.int32)],0)
    plane=np.zeros_like(original)
    cv2.fillPoly(plane,[(snapped if snapped is not None else polygon).astype(np.int32)],255)
    # 轮廓只是先验；不把整个轮廓内部锁为前景，允许自动排除枝叶与灯具。
    seed=np.where(original>0,cv2.GC_PR_FGD,cv2.GC_PR_BGD).astype(np.uint8)
    radius=max(2,round(max(w,h)*.006))
    safe=cv2.erode(original,np.ones((radius*2+1,radius*2+1),np.uint8))
    positives=region.get('positivePoints',[])
    if positives:
        for p in points(positives,scale):
            x,y=np.clip(p.astype(int),[0,0],[w-1,h-1]);
            if plane[y,x]:cv2.circle(seed,(int(x),int(y)),max(1,radius//2),cv2.GC_FGD,-1)
    elif np.any(safe):
        dt=cv2.distanceTransform(safe,cv2.DIST_L2,5);_,_,_,p=cv2.minMaxLoc(dt);cv2.circle(seed,p,radius,cv2.GC_FGD,-1)
    else:raise ValueError('区域过窄或未提供可靠前景点，请单面重新识别')
    for p in points(region['negativePoints'],scale) if region.get('negativePoints') else []:
        x,y=np.clip(p.astype(int),[0,0],[w-1,h-1]);cv2.circle(seed,(int(x),int(y)),max(1,radius//2),cv2.GC_BGD,-1)
    seed[plane==0]=cv2.GC_BGD
    if not np.any(seed==cv2.GC_FGD):raise ValueError('前景提示落在平面之外，请重新校准')
    cv2.setRNGSeed(20260926)
    cv2.grabCut(image,seed,None,np.zeros((1,65)),np.zeros((1,65)),5,cv2.GC_INIT_WITH_MASK)
    mask=np.where((seed==cv2.GC_FGD)|(seed==cv2.GC_PR_FGD),255,0).astype(np.uint8)
    mask[plane==0]=0
    fraction=float(np.count_nonzero(mask))/max(1,np.count_nonzero(plane))
    if fraction<.025:raise ValueError('细化后有效区域过少，未替换原区域')
    # 只柔化 1px 阶梯，避免吞掉细枝；输出尺寸与输入画幅一致。
    mask=cv2.GaussianBlur(mask,(3,3),.45);mask[plane==0]=0
    return mask,{'quad':(snapped/scale).tolist() if snapped is not None else None,'method':'OpenCV LSD + GrabCut','snappedEdges':count,'visibleFraction':fraction}

def clean_scene_mask(mask,request):
    """仅清极小孤岛和针孔，明确负点、人工孔洞与细枝语义保持不变。"""
    semantic=str(request.get('semantic',''))+str(request.get('name',''))
    if any(word in semantic.lower() for word in ['植物','树','枝','叶','花','plant','tree','foliage']):return mask
    result=(mask>127).astype(np.uint8)*255;scale=np.array([mask.shape[1],mask.shape[0]])
    protected=np.zeros_like(result)
    for hole in request.get('holes',[]):cv2.fillPoly(protected,[points(hole,scale).astype(np.int32)],255)
    for p in request.get('negativePoints',[]):cv2.circle(protected,tuple(np.clip(np.array(p)*scale,[0,0],scale-1).astype(int)),2,255,-1)
    limit=max(4,int(np.count_nonzero(result)*.0003))
    # 实体软包的纹理/褶皱不是镂空；显式 holes 和负点仍优先保留。
    solid=any(word in semantic.lower() for word in ['沙发','sofa','couch'])
    count,labels,stats,_=cv2.connectedComponentsWithStats(255-result,8)
    guarded=set(np.unique(labels[protected>0]).tolist());fill=np.zeros(count,bool)
    for i in range(1,count):
        x,y,w,h,area=stats[i]
        if (area<=limit or solid) and x>0 and y>0 and x+w<mask.shape[1] and y+h<mask.shape[0] and i not in guarded:fill[i]=True
    result[fill[labels]]=255
    count,labels,stats,_=cv2.connectedComponentsWithStats(result,8)
    keep=np.where(stats[:,cv2.CC_STAT_AREA]>limit)[0];keep=keep[keep!=0]
    return np.where(np.isin(labels,keep),result,0).astype(np.uint8)

def refine_result(image,request):
    mask,result=refine(np.array(image),request)
    mask=clean_scene_mask(mask,request)
    if request.get('path') and len(request['path'])>=2:result['path']=refine_path(mask,request['path'])
    contours,hierarchy=cv2.findContours(mask,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_SIMPLE)
    if contours:
        outer=max(range(len(contours)),key=lambda i:cv2.contourArea(contours[i]));scale=np.array([image.width,image.height])
        def polygon(contour):
            epsilon=1.1;ring=cv2.approxPolyDP(contour,epsilon,True)
            while len(ring)>256:
                epsilon*=1.3;ring=cv2.approxPolyDP(contour,epsilon,True)
            return (ring[:,0,:]/scale).tolist()
        result['polygon']=polygon(contours[outer])
        result['holes']=[polygon(c) for i,c in enumerate(contours) if hierarchy[0][i][3]==outer and cv2.contourArea(c)>3]
    return mask,{**result,'width':image.width,'height':image.height,'needsReview':True}

def run(root):
    request=json.loads((root/'mask.png').read_text(encoding='utf-8'))
    image=Image.open(root/'source.png').convert('RGB');image.thumbnail((1800,1800))
    if request.get('geometryOnly'):
        output=[];scale=np.array([image.width,image.height]);rgb=np.array(image)
        for region in request.get('regions',[])[:32]:
            mask=np.zeros((image.height,image.width),np.uint8);cv2.fillPoly(mask,[points(region['polygon'],scale).astype(np.int32)],255)
            for hole in region.get('holes',[]):cv2.fillPoly(mask,[points(hole,scale).astype(np.int32)],0)
            old=points(region['quad'],scale,True) if region.get('quad') else None
            q,count=wall_perspective(rgb,mask,old,str(region.get('name',''))+str(region.get('semantic',''))) if not region.get('manual') else (old,0)
            output.append({'id':region['id'],'quad':(q/scale).tolist() if q is not None else None,'evidence':count})
        return {'regions':output}
    checkpoint=Path(os.environ.get('MOMO_POSTER_MODELS',''))/'sam2.1_hiera_small.pt'
    if not checkpoint.is_file():raise ValueError('精细分面环境未安装，请运行 tools/poster/setup-scene.ps1；当前区域保持不变')
    if 'regions' in request:
        if not isinstance(request['regions'],list) or len(request['regions'])>32:raise ValueError('分面数量无效')
        results=[];accepted=[]
        for region in request['regions']:
            try:
                mask,result=refine_result(image,region);binary=mask>0
                if any(np.count_nonzero(binary & old)/max(1,np.count_nonzero(binary | old))>.94 for old in accepted):
                    results.append({'id':region['id'],'duplicate':True,'error':'与已识别面高度重合，已排除重复区域'});continue
                accepted.append(binary);stream=io.BytesIO();Image.fromarray(mask).save(stream,format='PNG')
                results.append({'id':region['id'],**result,'src':'data:image/png;base64,'+base64.b64encode(stream.getvalue()).decode()})
            except Exception as error:results.append({'id':region['id'],'error':str(error)})
        return {'regions':results}
    mask,result=refine_result(image,request);Image.fromarray(mask).save(root/'result.png')
    return {**result,'image':True}
