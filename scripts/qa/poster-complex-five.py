"""41–45 复杂版式真实压力测试；绘图与补齐沿用本地 Qwen 2.1。"""
import argparse, importlib.util, json, hashlib
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'.codex/poster-complex-five-20260927'
OUT.mkdir(exist_ok=True)
s=importlib.util.spec_from_file_location('complete',Path(__file__).with_name('poster-complete-five.py'))
base=importlib.util.module_from_spec(s);s.loader.exec_module(base)
base.OUT=OUT

SPECS=[
 ('41','多文字层级 · 咖啡促销','竖版精品咖啡促销海报，暖白纸张背景，深棕与橙色现代瑞士网格排版。中右部一袋直立无字深棕咖啡豆包装，前方单独一只白色咖啡杯，两者局部遮挡，柔和接触阴影。左侧两栏详细优惠信息与小字，底部细线分隔信息栏。大标题、次标题、巨大价格、说明文字有明显层级。所有文字独立排在物品外面，文字排版占总画面的55%。', ['秋日咖啡节','把日子慢慢冲开','第二件半价','精品拼配 ¥69','手冲单品 ¥89','每日限量100份','活动时间 10.01—10.07','满199包邮','新客立减20元','门店与线上同步'],1536,2048),
 ('42','多元素遮挡 · 香氛礼物','复杂高端香氛产品海报，奶油灰背景。一只大型透明琥珀香水瓶，瓶颈系有一条连贯酒红丝带和蝴蝶结，蝴蝶结是产品附属品。瓶后左侧一支独立带叶尤加利枝，被瓶身遮住部分枝干；右前方一朵完整浅粉玫瑰遮住瓶底小部分；左下方一只独立金色圆盖。四个实体，空间层次明确，玻璃透亮，真实柔和投影，瓶后有微弱金色产品光晕。标题与两列说明排在空白处。', ['香遇秋光','限定香氛礼盒','前调 · 柑橘','中调 · 玫瑰','后调 · 雪松','50mL / ¥299'],1536,2048),
 ('43','三产品与价格栏 · 护肤对比','竖版护肤品三栏比较海报，浅薄荷背景，三个彼此独立无字产品从左到右摆放：左边透明蓝色滴管精华瓶，中间乳白矮圆面霜罐，右边高挑浅绿按压乳液瓶。中间产品略靠前，投影分别落在台面。下半部三个整齐价格和功效信息栏，对应三个产品。顶部主标题和横向副标题；细线与圆角小色块作为平面设计背景，产品本身没有商标字。', ['早晚养护三重奏','按肤况搭配你的日常','01 精华','02 面霜','03 乳液','补水透亮','锁水修护','轻盈保湿','¥159 / 30mL','¥199 / 50g','¥129 / 120mL'],1536,2048),
 ('44','三照片重叠拼贴 · 山海旅行','横版旅行杂志宣传海报，米白纸张背景，三张独立矩形照片卡片带白边：左侧最大照片为青绿色山谷瀑布；中间照片为海边灯塔，轻微顺时针旋转并遮挡左照片右边；右侧照片为森林木屋，轻微逆时针旋转并遮挡中间照片下角。照片内各自是完整场景，不要把三个场景画成同一全景。卡片之间有轻微纸张投影。上方大标题，下方三列行程介绍与价格，每张照片的内容可以整体替换，文字都在卡片外。', ['把周末交给山海','三条路线 · 随心出发','01 山谷漫步','02 灯塔日落','03 森林小住','两天一夜 ¥699起','含交通与住宿','每周五出发'],2048,1536),
 ('45','图文混排 · 陶艺展览','竖版高端陶艺展览编辑海报，暖灰纸张底，黑色与铁锈红排字。左上是巨大中文标题与日期，右上短说明。中间左侧一张大矩形照片，内容是工作室中双手制作陶碗的特写；右侧一张小矩形照片，是陶瓷釉面纹理微距。两张照片不重叠，矩形图像整体可替换。底部右侧独立抠出的白色不规则陶瓷花瓶，瓶前投下柔和阴影，瓶口无花。左下为展览信息的密集多行文字，带编号、细线与大留白，像专业杂志跨页编辑而不是简单纯色底加字。', ['器物之间','当代陶艺特展','2026.10.18—11.08','以双手感受泥土的温度','看见日常器物的另一种可能','01 手作现场','02 材料实验','03 生活美学','开放时间 10:00—18:00','周一闭馆','城市艺术中心 · 二层','预约入场 / 免费'],1536,2048),
]
CASES=[dict(id=i,name=n,scene=s,copy=t,width=w,height=h,seed=202609270000+int(i)) for i,n,s,t,w,h in SPECS]
for c in CASES:
 c['recognitionContext']='原稿中错字和乱码按 OCR 原样归属文字层，不擅自改成预期文案。产品表面标识属于产品自身。实体与独立光效如超过六层，明确报告未覆盖内容，禁止将不同实体混成同一层。'
 if c['id'] in ['44','45']:c['recognitionContext']+='照片卡片（连同白边）是一个完整编辑单元，每张照片分别作为 subject，照片内部的人、山水、建筑或釉面不拆开；在卡片四角内和中心给出正标记，外部给出负标记。'

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('phase',choices=['generate','vision']);p.add_argument('--ids',nargs='*');args=p.parse_args()
 base.save(OUT/'cases.json',CASES)
 base.save(OUT/'workflow-provenance.json',{'source':str(base.local.run.SOURCE),'sha256':hashlib.sha256(base.local.run.SOURCE.read_bytes()).hexdigest(),'generation':'Qwen Image 2.1','completion':'Qwen Image 2.1','sourceReadOnly':True})
 for c in CASES:
  if args.ids and c['id'] not in args.ids:continue
  folder=OUT/c['id'];folder.mkdir(exist_ok=True)
  if args.phase=='generate':
   prompt=c['scene']+'准确排版以下全部文案，每条只出现一次，不增加其他文字：'+'；'.join('「'+t+'」' for t in c['copy'])+'。高品质商业成稿，文字清晰可读，版式完整。'
   base.save(folder/'design.json',{**c,'prompt':prompt});base.local.qwen(c,folder,prompt)
  else:
   for model in ['MiniMax-M3','k3']:
    if (folder/model/'failure.json').exists():print(c['id'],model,'保留失败记录，不自动重试',flush=True);continue
    base.recognition(c,folder,model)
  print(c['id'],args.phase,'完成',flush=True)
