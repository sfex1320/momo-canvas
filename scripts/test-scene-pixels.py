"""边缘拟合必须改善偏移，并保留有负点提示的细遮挡。"""
import importlib.util
from pathlib import Path
import cv2
import numpy as np
spec=importlib.util.spec_from_file_location('scene',Path(__file__).resolve().parents[1]/'tools/poster/scene_worker.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
image=np.full((240,360,3),40,np.uint8)
q=np.array([[70,60],[270,45],[310,180],[40,190]],np.int32)
cv2.fillConvexPoly(image,q,(190,185,170));cv2.line(image,(160,90),(175,155),(20,80,20),6)
region={'quad':((q+np.array([5,-4]))/[360,240]).tolist(),'polygon':(q/[360,240]).tolist(),'holes':[],
 'positivePoints':[[.3,.4],[.65,.4]],'negativePoints':[[165/360,115/240]]}
mask,result=module.refine(image,region)
error=np.linalg.norm(np.array(result['quad'])*[360,240]-q,axis=1).mean()
assert error<5, f'棱线未向真实边缘靠近：{error}'
assert mask[115,165]<40,'遮挡枝条必须排除'
assert mask[100,110]>220,'干净平面必须保留'
assert mask[5,5]==0,'不能溢出平面'
road=np.zeros((240,360),np.uint8)
cv2.line(road,(180,220),(180,20),255,40)
route=[{'p':[.47,.9],'left':.1,'right':.1},{'p':[.47,.1],'left':.1,'right':.1}]
path=module.refine_path(road,route)
assert all(abs(p['p'][0]-.5)<.01 for p in path),'道路中心应回到真实像素带内'
assert all(.045<p['left']<.065 for p in path),'道路半宽应按路肩收窄'
print('像素棱线拟合与细遮挡回归通过',round(error,2))
full=np.full((200,300),255,np.uint8)
outside=np.array([[-20,-40],[320,-80],[340,250],[-10,210]],np.float64)
fixed,count=module.quad_from_mask(full,outside)
assert np.allclose(fixed,outside),'画面裁切边不能把透视面拉成屏幕矩形'
noise=np.zeros((200,300),np.uint8);noise[20:180,20:280]=255;noise[70:72,70:72]=0;noise[100:102,100:102]=0;noise[120:140,120:140]=0
clean=module.clean_scene_mask(noise,{'name':'桌面','negativePoints':[[101/300,101/200]]})
assert clean[70,70]==255,'移除未被标注的针孔噪声'
assert clean[101,101]==0,'保留负点明确的细孔'
assert clean[130,130]==0,'保留真实大孔'
assert np.array_equal(noise,module.clean_scene_mask(noise,{'name':'植物'})),'植物细枝不自动填洞'
sofa=module.clean_scene_mask(noise,{'name':'沙发','negativePoints':[[101/300,101/200]]})
assert sofa[130,130]==255 and sofa[101,101]==0,'实体软包去除纹理漏选，仍保留明确负点'
print('裁切边透视与噪声孔洞保护通过')

# 有遮挡且顶边被照片裁切：三条独立线朝同一消失点汇聚。
wall=np.zeros((400,600),np.uint8);cv2.fillPoly(wall,[np.array([[200,0],[599,0],[599,360],[200,210]],np.int32)],255)
room=np.full((400,600,3),210,np.uint8);vp=np.array([-400.,-30.])
for y in [210,238,270]:
    a=np.array([200.,y]);b=vp+(a-vp)*((590-vp[0])/(a[0]-vp[0]));cv2.line(room,tuple(a.astype(int)),tuple(b.astype(int)),(55,55,55),3)
wrong=np.array([[200,0],[599,0],[599,360],[200,360]],np.float64)
fixed,evidence=module.wall_perspective(room,wall,wrong,'主墙')
assert evidence>=3,'必须有至少三条独立结构线才自动估计'
assert fixed[2,1]-fixed[3,1]>90,'底边不能继续水平'
assert min(fixed[:2,1])<-10,'画面上沿裁切不能截平透视顶边'
no_lines=np.full_like(room,210)
assert np.array_equal(module.wall_perspective(no_lines,wall,wrong,'墙面')[0],wrong),'无结构线不可臆造透视'
assert np.array_equal(module.wall_perspective(room,wall,wrong,'沙发')[0],wrong),'家具曲面不套用墙面规则'
print('遮挡墙面消失方向与证据不足保护通过')
