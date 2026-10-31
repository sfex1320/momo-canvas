"""正式像素引擎的确定性回归，不调用绘画模型。"""
import importlib.util,io,base64
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw
root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('engine',root/'src-tauri/src/poster_masks.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def data(im):
 s=io.BytesIO();im.save(s,format='PNG');return 'data:image/png;base64,'+base64.b64encode(s.getvalue()).decode()
def pixels(src):return np.asarray(Image.open(io.BytesIO(base64.b64decode(src.split(',')[1]))).convert('RGBA'))
im=Image.new('RGBA',(160,200),'#e0d0c0');d=ImageDraw.Draw(im);d.rectangle((50,50,105,155),fill='#104080');d.rectangle((25,70,55,90),fill='#e04060')
plan=[{'id':'product','name':'产品和彩带','role':'subject','box':[.14,.23,.55,.58],'positivePoints':[[.5,.5],[.22,.4]],'negativePoints':[[.12,.12]],'attachments':['彩带']},{'id':'bg','role':'background','name':'背景','box':[0,0,1,1]}]
r=m.segment_poster({'image':data(im),'plan':plan,'texts':[],'engine':'grabcut'})
p=pixels(r['layers'][0]['src']);assert p.shape==(200,160,4);assert np.array_equal(p[:,:,:3],np.array(im)[:,:,:3]);assert p[80,35,3]>200;assert p[5,5,3]==0
assert r['engine']=='grabcut';assert len(r['layers'])==1
assert 'productId' not in r['layers'][0]
class FloatPredictor:
 def set_image(self,image):self.image=image
 def predict(self,**kwargs):
  # SAM 实际接口可返回浮点 0/1，候选合并仍须按布尔蒙版计算。
  mask=np.zeros((200,160),dtype=np.float32);mask[50:156,50:106]=1;mask[70:91,25:56]=1
  return np.stack([mask,mask,mask]),np.array([.8,.7,.6]),None
m.poster_sam=lambda:(FloatPredictor(),'SAM 浮点回归')
sam=m.segment_poster({'image':data(im),'plan':plan,'texts':[],'engine':'sam2'})
assert pixels(sam['layers'][0]['src'])[80,35,3]>200
textim=im.copy();td=ImageDraw.Draw(textim);td.rectangle((0,0,159,45),fill='#c8c8c8');td.line((12,18,145,18),fill='white',width=3);td.rectangle((55,24,65,39),fill='#101010')
ocr=[{'id':'t','confirmedText':'字','sourceBox':[5,5,145,38],'sourcePolygon':[[5,5],[150,5],[150,43],[5,43]]}]
text_result=m.segment_poster({'image':data(textim),'plan':plan,'texts':ocr,'engine':'grabcut'})
glyph=pixels(text_result['layers'][-1]['src']);assert glyph[30,60,3]>200;assert glyph[18,100,3]==0
bg=Image.new('RGB',(160,200),(180,180,180));src=np.array(bg).astype(float);src[110:160,30:130]*=.65
e=m.extract_effects({'image':data(Image.fromarray(src.astype('uint8'))),'background':data(bg),'occupied':data(Image.new('RGBA',bg.size)),'plan':[{'id':'shadow','name':'投影','role':'decoration','effect':'shadow','box':[.1,.45,.8,.45]}]})
ep=pixels(e['layers'][0]['src']);assert 30<ep[130,70,3]<150;assert ep[10,10,3]==0;assert np.all(ep[:,:,:3]==0)
print('通过：原尺寸RGB、包装附件、背景排除、软投影Alpha、效果范围')
