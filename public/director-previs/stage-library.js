/* 白模片场目录。宽、高、深及摆位都使用米；先安置大件，再让小件落到支撑面上。 */
(function(scope){
  'use strict';
  const maxProps=48,maxActors=6;
  const people={},props={},scenes={};
  function person(id,label,group,height,seated,words,en){people[id]={label,group,height,seated,words:words.split('|'),en};}
  person('adult','成人','人物',1.75,1.39,'成年人|成年男子|成年女子|成人|大人|爸爸|妈妈|父亲|母亲|男子|女子|男人|女人|青年|演员|大人|adult','adult');
  person('child','儿童','人物',1.14,.934,'小朋友|小孩子|孩子|儿童|小孩|男孩|女孩|小学生|child|kid','child');
  person('teen','少年','人物',1.53,1.15,'少年|少女|青少年|中学生|teenager|teen','teenager');
  person('senior','老人','人物',1.60,1.18,'老爷爷|老奶奶|老年人|老人|爷爷|奶奶|祖父|祖母|elder','older adult');
  person('mechanical','机械替身','人物',1.75,1.39,'机械替身|机械演员|机器人|robot','mechanical performer');
  person('dog','犬','动物',.72,.62,'小狗|大狗|狗狗|狗|犬|puppy|dog','dog');
  person('cat','猫','动物',.36,.36,'小猫|猫咪|猫|kitten|cat','cat');
  person('rabbit','兔子','动物',.40,.40,'小兔子|小兔|兔子|白兔|兔|rabbit','rabbit');
  person('horse','马','动物',1.87,1.87,'马驹|骏马|小马|白马|黑马|棕马|匹马|horse','horse');
  person('deer','鹿','动物',1.39,1.39,'梅花鹿|小鹿|雄鹿|鹿|deer','deer');
  person('bird','鸟','动物',.26,.26,'小鸟|飞鸟|鸽子|麻雀|鸟|bird|pigeon','bird');
  function prop(id,label,group,dims,aliases,en){props[id]={label,group,dims,words:aliases.split('|'),en};}
  const furniture='家具与建筑',everyday='随身与桌面',street='街景与交通',film='片场器材',primitive='基础体';
  prop('box','方箱',primitive,[.75,.75,.75],'方箱|货箱|木箱|箱子','box');
  prop('sphere','球体',primitive,[.8,.8,.8],'球体|圆球','sphere');
  prop('cylinder','圆柱',primitive,[.6,1.1,.6],'圆柱','cylinder');
  prop('pillar','立柱',furniture,[.45,2.8,.45],'立柱|柱子','column');
  prop('wall','背景墙',furniture,[4.6,2.6,.18],'背景墙|墙面|墙','wall');
  prop('door','门框',furniture,[1.25,2.25,.2],'门框|房门|大门|入口门','door frame');
  prop('table','长桌',furniture,[1.35,.76,.82],'餐桌|长桌|书桌|桌子','table');
  prop('bench','长椅',furniture,[1.7,.46,.6],'长椅|长凳|候车椅','bench');
  prop('chair','靠背椅',furniture,[.5,.88,.55],'办公椅|靠背椅|椅子|单椅','chair');
  prop('sofa','沙发',furniture,[2.00,.88,.88],'沙发|双人沙发','sofa');
  prop('bed','床',furniture,[1.45,.91,2.05],'病床|单人床|双人床|床铺|床','bed');
  prop('shelf','书架',furniture,[1.6,1.95,.38],'书架|书柜|货架|陈列架','shelving');
  prop('counter','工作台',furniture,[2.1,.95,.72],'收银台|柜台|料理台|工作台|吧台','counter');
  prop('board','黑板',furniture,[2.1,1.70,.48],'黑板|白板|教学板','classroom board');
  prop('window','窗框',furniture,[1.65,1.7,.14],'落地窗|窗户|窗框|窗子','window frame');
  prop('stairs','台阶',furniture,[1.8,1.05,2.10],'台阶|楼梯','stairs');
  prop('fridge','冰箱',furniture,[.72,1.62,.68],'冰箱|冷柜','refrigerator');
  prop('stove','炉灶',furniture,[.90,.94,.71],'炉灶|灶台|炉台','stove');
  prop('sink','洗手台',furniture,[.82,.95,.60],'水槽|洗手台|洗菜池|水池','sink');
  prop('books','书本',everyday,[.27,.11,.22],'书本|一摞书|教材|书籍','books');
  prop('cup','杯子',everyday,[.15,.13,.11],'咖啡杯|水杯|杯子|茶杯','mug');
  prop('bottle','水瓶',everyday,[.088,.29,.088],'水瓶|瓶子|保温瓶|矿泉水','bottle');
  prop('phone','手机',everyday,[.082,.014,.164],'手机|电话机|手提电话','phone');
  prop('laptop','笔记本电脑',everyday,[.35,.23,.27],'笔记本电脑|电脑|笔电','laptop');
  prop('deskLamp','台灯',everyday,[.28,.48,.24],'台灯|书桌灯','desk lamp');
  prop('bag','背包',everyday,[.34,.52,.23],'双肩包|背包|书包','backpack');
  prop('case','行李箱',everyday,[.43,.81,.28],'行李箱|旅行箱|拉杆箱','suitcase');
  prop('bowl','食盆',everyday,[.28,.09,.24],'食盆|饭盆|猫碗|狗碗|碗','bowl');
  prop('birdcage','手提鸟笼',everyday,[.34,.49,.34],'鸟笼|手提鸟笼','birdcage');
  prop('basket','提篮',everyday,[.44,.36,.33],'篮子|提篮|果篮','basket');
  prop('platform','站台',street,[3.7,.42,9],'月台|站台','platform');
  prop('rail','双轨',street,[1.44,.14,12],'铁路轨道|铁路|双轨|铁轨|钢轨','rail track');
  prop('train','列车',street,[2.03,2.53,6],'车厢|列车|火车','train');
  prop('car','轿车',street,[1.76,1.48,4.1],'轿车|小汽车|私家车|汽车','car');
  prop('van','厢式车',street,[1.95,2.15,4.6],'厢式车|面包车|货车','van');
  prop('bike','自行车',street,[.59,1.10,1.76],'自行车|单车|脚踏车','bicycle');
  prop('tree','树',street,[1.75,3.65,1.65],'一棵树|树木|大树|行道树|树','tree');
  prop('planter','花箱',street,[.98,.69,.52],'花箱|花坛|盆栽|花盆','planter');
  prop('fence','栅栏',street,[2.4,1.15,.15],'栅栏|围栏|栏杆','fence');
  prop('streetlamp','路灯',street,[.65,3.30,.38],'街灯|路灯','street light');
  prop('sign','站牌',street,[.62,2.10,.38],'站牌|指示牌|路牌','street sign');
  prop('cart','推车',street,[.80,1.05,1.22],'小推车|手推车|推车|器材车','cart');
  prop('tent','帐篷',street,[2.45,1.45,2.1],'帐篷|营帐','tent');
  prop('tripodCamera','三脚架摄影机',film,[.84,1.48,.82],'三脚架摄影机|摄影机道具|摄像机道具|三脚架|摄影机架','camera on tripod');
  prop('boom','吊杆话筒',film,[1.58,2.18,.72],'吊杆话筒|收音吊杆|话筒架|麦克风架','boom microphone');
  prop('clapper','场记板',film,[.31,.27,.026],'场记板|打板器','clapperboard');
  prop('roadcase','器材箱',film,[.82,.70,.48],'器材箱|航空箱','equipment case');
  prop('screen','反光板',film,[1.10,1.68,.65],'反光板|反光屏','reflector on stand');

  // 每项为类型、横向、纵深、朝向；在表面放置的小件使用显式标高。
  function set(id,label,group,words,layout){scenes[id]={label,group,words:words.split('|'),layout};}
  set('bare','空摄影棚','基础','空摄影棚|空棚|空场|纯背景',[]);
  set('room','室内房间','室内','室内房间|房间|室内',[['wall',0,4.2],['door',-1.95,3.8],['table',2.0,1.25],['chair',2,2.0,180]]);
  set('living','客厅','室内','客厅|起居室|会客厅',[['wall',0,4.1],['sofa',-.15,2.55,0],['table',1.85,.55],['window',1.30,3.9,0,.43],['books',1.85,.54,0,.76],['planter',-2.05,2.2]]);
  set('bedroom','卧室','室内','卧室|寝室|卧房',[['wall',0,4.2],['bed',-1.35,2.20,180],['table',.35,2.80],['deskLamp',.65,2.80,0,.76],['window',1.30,4.0,0,.55],['door',2.25,.85,90]]);
  set('kitchen','厨房','室内','厨房|后厨|灶间',[['wall',0,3.55],['fridge',-1.95,2.63,180],['counter',.04,2.8,180],['sink',1.58,2.73,180],['stove',2.28,1.6,-90],['cup',.26,2.68,0,.95]]);
  set('cafe','咖啡馆','室内','咖啡馆|咖啡厅|咖啡店|茶馆|餐厅|cafe|café',[['counter',1.45,3.05,180],['table',-1.8,1.34],['chair',-1.8,2.08,180],['chair',-2.45,1.12,65],['cup',-1.72,1.35,0,.76],['window',-.7,3.97,0,.45],['planter',2.95,.94]]);
  set('classroom','教室','公共空间','教室|课堂|课室|讲堂',[['board',0,3.55,180],['table',-1.62,1.4],['chair',-1.62,.68],['table',1.65,1.4],['chair',1.65,.68],['books',1.62,1.38,0,.76]]);
  set('office','办公室','公共空间','办公室|办公区|会议室',[['wall',0,4.],['table',-1.60,1.65],['chair',-1.68,2.23,180],['laptop',-1.64,1.63,0,.76],['shelf',1.80,3.2,180],['window',-.60,3.87,0,.52]]);
  set('library','图书馆','公共空间','图书馆|书店|阅览室',[['shelf',-2.30,2.5,90],['shelf',0,3.68,180],['shelf',2.25,2.55,-90],['table',1.6,.2],['books',1.64,.2,0,.76],['chair',1.72,-.52]]);
  set('clinic','诊室','公共空间','病房|诊室|医院|诊所',[['wall',0,4.0],['bed',-1.60,2.34,180],['cart',-.35,2.51],['chair',1.95,.66,260],['sink',1.75,3.32,180],['door',2.56,2.2,90]]);
  set('hall','长廊','公共空间','长廊|走廊|通道|楼道',[['wall',-2.5,2.1,90],['wall',2.5,2.1,90],['door',0,4.1],['bench',-1.9,1.9,90]]);
  set('depot','仓库','公共空间','仓库|厂房|库房|车间',[['shelf',-2.15,2.40,90],['roadcase',1.69,1.4],['box',1.74,2.29],['cart',-.47,3.0],['door',0,4.05]]);
  set('station','铁路站台','外景','火车站|火车进站|站台|月台|铁轨|钢轨|铁路',[['platform',-1.65,1],['rail',2.15,2],['bench',-2.7,1.5]]);
  set('street','街角','外景','十字路口|街角|街道|路边|街头|人行道',[['car',2.80,2.4,7],['streetlamp',-2.0,1.95],['sign',-1.8,3.54],['planter',-2,.05],['door',.20,4.27]]);
  set('busstop','公交站','外景','公交车站|公交站|公共汽车站|巴士站',[['bench',-.95,2.0,180],['sign',1.27,2.29],['streetlamp',-2.45,2.5],['van',3.25,3.12]]);
  set('yard','庭院','外景','庭院|院落|院子',[['fence',0,3.9],['tree',-2.1,2.85],['bench',1.75,2.16,215],['planter',-1.89,.58]]);
  set('park','公园草地','外景','公园|草坪|草地|林间|树林|花园',[['tree',-2.65,3.07],['tree',2.64,4.00],['bench',1.82,1.95,210],['fence',-.1,4.0],['planter',-2.5,.45]]);
  set('camp','营地','外景','露营地|营地|露营|野营',[['tent',-1.92,2.38],['tree',2.53,3.88],['bench',1.66,1.31,240],['bag',-2.50,.82],['bottle',1.68,1.3,0,.46]]);
  set('studio','摄影棚','制作现场','摄影棚|拍摄现场|片场|录影棚|演播室',[['tripodCamera',-2.13,.4,50],['boom',1.92,1.58,220],['screen',-1.73,3.20,135],['roadcase',2.18,-.37],['clapper',2.12,-.39,0,.70]]);
  const englishSets={bare:'empty soundstage',room:'interior room',living:'living room',bedroom:'bedroom',kitchen:'kitchen',cafe:'café',classroom:'classroom',office:'office',library:'library',clinic:'clinic',hall:'corridor',depot:'warehouse',station:'railway platform',street:'street corner',busstop:'bus stop',yard:'courtyard',park:'park',camp:'campsite',studio:'film studio'};
  for(const [id,en] of Object.entries(englishSets))scenes[id].en=en;

  prop("stageSword","道具长剑","戏剧兵器",[0.201,0.96,0.046],"长剑|道具剑","Sword");
  prop("stageDagger","道具短匕","戏剧兵器",[0.068,0.32,0.026],"短匕|匕首","Dagger");
  prop("stageBow","木弓","戏剧兵器",[0.365,1.35,0.06],"木弓|长弓","Bow_Wooden");
  prop("stageShield","圆盾","戏剧兵器",[0.62,0.62,0.187],"圆盾|盾牌","Shield_Round");
  prop("stageSpear","长矛","戏剧兵器",[0.106,1.95,0.065],"长矛|长枪","Spear");
  prop("stageAxe","单刃斧","戏剧兵器",[0.169,0.76,0.036],"单刃斧|斧头","Axe");
  prop("stageHammer","双面战锤","戏剧兵器",[0.357,0.8,0.13],"双面战锤|战锤","Hammer_Double");
  prop("stageBarrel","箍木桶","外景陈设",[0.697,0.9,0.691],"箍木桶|木桶","Barrel");
  prop("stageSack","开口麻袋","外景陈设",[0.443,0.308,0.6],"开口麻袋|麻袋","Bag_Open");
  prop("stageCrate","木板货箱","外景陈设",[0.8,0.8,0.8],"木板货箱","Crate");
  prop("stagePot","野炊锅","外景陈设",[0.339,0.205,0.4],"野炊锅|炊锅","Pot");
  prop("stageTorch","木柄火把","外景陈设",[0.11,0.65,0.101],"木柄火把|火把","WoodenTorch");
  prop("stageChest","旅行宝箱","外景陈设",[0.86,0.741,0.746],"旅行宝箱|宝箱","Chest_Closed");
  prop("bunkBed","双层床","室内陈设",[1.139, 1.592, 2.1],"双层床|上铺|下铺","Bed Bunk");
  prop("tub","浴缸","室内陈设",[0.701, 0.549, 1.7],"浴缸|浴池","Bathroom Bathtub");
  prop("washer","洗衣机","室内陈设",[0.756, 0.86, 0.774],"洗衣机|滚筒洗衣机","Bathroom WashingMachine");
  prop("fireplace","壁炉","室内陈设",[1.8, 1.419, 0.641],"壁炉|炉台","Fireplace");
  prop("curtains","双幅窗帘","室内陈设",[1.796, 2.25, 0.247],"双幅窗帘|布窗帘","Curtains Double");
  prop("chandelier","枝形吊灯","室内陈设",[1.12, 0.715, 1.12],"枝形吊灯|水晶吊灯","Light Chandelier");
  prop("floorLight","落地灯","室内陈设",[0.272, 1.55, 0.286],"落地灯|立式灯","Light Floor1");
  prop("drawers","抽屉柜","室内陈设",[1.03, 0.391, 0.331],"抽屉柜|斗柜","Drawer 3");
  prop("stool","圆凳","室内陈设",[0.236, 0.48, 0.248],"圆凳|矮凳","Stool");
  prop("firstAid","急救箱","野外与随身",[0.38, 0.258, 0.137],"急救箱|药箱","FirstAidKit Hard");
  prop("fieldRadio","对讲机","野外与随身",[0.184, 0.23, 0.062],"对讲机|手持电台","Radio");
  prop("compass","指南针","野外与随身",[0.095, 0.084, 0.074],"指南针|指北针","Compass Open");
  prop("campfire","营火柴堆","野外与随身",[1.05, 0.326, 0.958],"营火柴堆|营火堆","Bonfire");
  prop("raft","木筏","野外与随身",[1.214, 0.437, 2.4],"木筏|筏子","Raft");
  prop("paddle","船桨","野外与随身",[0.164, 0.03, 1.46],"船桨|木桨","Raft Paddle");
  prop("spade","铁锹","野外与随身",[0.237, 1.14, 0.054],"铁锹|园艺铲","Shovel");
  prop("trafficSignal","交通信号灯","街景与交通",[0.452, 3.2, 0.329],"交通信号灯|红绿灯","TrafficLight");
  prop("bridge","道路桥段","街景与交通",[7.5, 2.872, 7.5],"道路桥段|公路桥","Street Bridge");
  prop("gazebo","木凉亭","村落与交通",[4.234, 5.5, 5.142],"木凉亭|亭台|凉亭","Gazebo");
  prop("oldStable","木马棚","村落与交通",[4.8, 2.543, 3.398],"木马棚|草棚|马棚","Stable");
  prop("villageWell","石井","村落与交通",[0.959, 1.8, 1.445],"石井|水井|井台","Well");
  prop("marketAwning","布篷摊位","村落与交通",[2.078, 2.293, 2.6],"布篷摊位|市集摊位|货摊","MarketStand 1");
  prop("hayBale","干草堆","村落与交通",[0.881, 1.3, 0.909],"干草堆|草垛","Hay");
  prop("wildGrass","野草丛","山野布景",[0.303, 1.15, 0.423],"野草丛|草丛","Grass 2");
  prop("hillRock","山丘岩坡","山野布景",[4.605, 5.2, 4.889],"山丘岩坡|岩坡|山岩","Rock Moss 2");
  prop("trailRock","路边卵石","山野布景",[0.428, 0.451, 0.72],"路边卵石|卵石|石块","Rock 4");
  prop("appleFruit","苹果","餐食与作物",[0.062, 0.095, 0.054],"苹果|鲜苹果","Apple Harvested");
  prop("riceCrop","稻株","餐食与作物",[0.817, 1.0, 0.924],"稻株|稻穗|水稻","Rice 4");
  prop("costumeHelm","戏服头盔","服装配饰",[0.255, 0.35, 0.276],"戏服头盔|头盔|盔帽","Helmet2");
  set('meadow','草地林缘','自然外景','草地林缘|草地|林缘',[['wildGrass',-2.5,.5],['wildGrass',2.2,2,30],['wildGrass',-.6,4.2,60],['tree',-3.5,4.6],['tree',3.3,5.1],['trailRock',1.3,.4]]);
  set('hillPass','山丘隘口','自然外景','山丘隘口|山丘|山道',[['hillRock',-3.9,2.9,15],['hillRock',3.4,5,-22],['trailRock',-1.8,-.7],['wildGrass',2.1,.6],['tree',-3.4,6]]);
  set('hayShelter','枯棚前','乡野布景','枯棚前|枯棚|马棚前',[['oldStable',.3,3.7],['hayBale',-2.7,1.9,32],['hayBale',2.5,3.5],['fence',3.1,1.4,90],['stageBarrel',-2.5,.2]]);
  set('gardenPavilion','庭园凉亭','乡野布景','庭园凉亭|亭台楼阁|亭台|凉亭',[['gazebo',.2,3.6],['tree',-3.3,2.6],['planter',2.5,1.2],['bench',-2,-.2,45],['trailRock',2.1,-.4]]);
  set('villageWellSet','井台巷口','乡野布景','井台巷口|村口水井',[['villageWell',1.5,1.3],['oldStable',-2.3,4.5],['cart',2.9,4.5,20],['stagePot',.7,-.2],['fence',-3,1.2,90]]);
  set('riceField','稻田田埂','自然外景','稻田田埂|水稻田|稻田',[...[-2.6,2.6].flatMap(x=>[.2,1.5,2.8,4.1].map(z=>['riceCrop',x,z])),['hayBale',3.7,4.3],['spade',-1.8,3]]);
  set('fairStall','旧街早市','街景','旧街早市|菜市口|早市',[['marketAwning',-2.1,2.4],['marketAwning',2.25,3.9,175],['cart',2.5,.3,60],['basket',-1.5,.3],['stageSack',-3,.5]]);
  set('riverLanding','野渡码头','自然外景','野渡码头|渡口',[['raft',-.4,2.4,20],['paddle',-1.8,.8],['bridge',2.8,5.5,90],['trailRock',-2.5,-.3],['wildGrass',1.4,-.2]]);
  set('wardrobe','后台更衣间','室内','后台更衣间|戏服间|更衣间',[['wall',0,4],['curtains',1.45,3.8],['table',-1.6,2.2],['costumeHelm',-1.6,2.2,0,.76],['stool',-.9,1],['floorLight',2.2,2.3]]);
  set('fieldBase','外景补给营','乡野布景','外景补给营|野外补给站',[['tent',-2,3.2],['van',3.2,3.3,30],['campfire',.25,.4],['roadcase',-2.1,.25],['firstAid',-2.1,.25,0,.7]]);
  prop("vanityMirror","浴室镜","室内陈设",[0.558, 0.8, 0.088],"浴室镜|梳妆镜|洗手间镜子|化妆镜","Bathroom Mirror1");
  prop("showerUnit","淋浴间","室内陈设",[1.122, 2.1, 1.12],"淋浴间|淋浴房|淋浴隔间","Bathroom Shower1");
  prop("toilet","坐便器","室内陈设",[0.504, 0.8, 0.712],"坐便器|马桶|抽水马桶","Bathroom Toilet");
  prop("tissueRoll","卫生纸卷","室内陈设",[0.122, 0.14, 0.071],"卫生纸卷|卷纸|厕纸","Bathroom ToiletPaper");
  prop("bathTowel","浴巾","室内陈设",[0.65, 0.359, 0.088],"浴巾|毛巾|浴室毛巾","Bathroom Towel");
  prop("roundRug","圆形地毯","室内陈设",[1.576, 0.012, 1.6],"圆形地毯|圆地毯|圆毯","Carpet Round");
  prop("kitchenCabinet","橱柜","室内陈设",[0.645, 1.0, 0.684],"橱柜|厨房柜|灶柜","Kitchen Cabinet1");
  prop("oven","烤箱","室内陈设",[0.55, 0.88, 0.61],"烤箱|烘烤箱|烘焙炉","Kitchen Oven");
  prop("nightStand","床头柜","室内陈设",[0.6, 0.52, 0.6],"床头柜|床边柜","NightStand 1");
  prop("wallShelf","壁挂架","室内陈设",[0.85, 0.319, 0.45],"壁挂架|墙面搁板|壁架","Shelf Small2");
  prop("skillet","平底锅","餐厨器具",[0.21, 0.041, 0.39],"平底锅|煎锅|不粘锅","Pan Small");
  prop("smallPot","小汤锅","餐厨器具",[0.229, 0.08, 0.27],"小汤锅|奶锅|炖锅","Pot Small");
  const poseStyles={
    crouch:{label:'下蹲',en:'crouching',rig:{hipBend:68,kneeL:113,kneeR:113,lean:18,armL:38,armR:38}},
    point:{label:'向前指示',en:'pointing forward',rig:{armR:85,elbowR:4,headYaw:10}},
    carry:{label:'双手托举',en:'carrying an object in both arms',rig:{armL:39,armR:39,elbowL:59,elbowR:59}},
    inspect:{label:'俯身观察',en:'leaning forward to inspect',rig:{lean:34,hipBend:16,kneeL:20,kneeR:23,headPitch:16,armR:37}},
    wave:{label:'举手招呼',en:'waving with one hand raised',rig:{armR:114,elbowR:51,headYaw:-12}},
    reach:{label:'高处取物',en:'reaching overhead with both hands',rig:{armR:137,armL:129,elbowR:27,elbowL:28,headPitch:-22}}
  };
  const labelMap=table=>Object.fromEntries(Object.entries(table).map(([id,e])=>[id,e.label]));
  const actorsNames=labelMap(people),propNames=labelMap(props),setNames=labelMap(scenes);
  const propDims=Object.fromEntries(Object.entries(props).map(([id,e])=>[id,e.dims]));
  const heights=Object.fromEntries(Object.entries(people).map(([id,e])=>[id,e.height]));
  const seated=Object.fromEntries(Object.entries(people).map(([id,e])=>[id,e.seated]));
  const isAnimal=model=>people[model]?.group==='动物';
  const limit=(n,l,h)=>Math.max(l,Math.min(h,n));
  const digits={'零':0,'一':1,'两':2,'二':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10};
  function numeral(value){
    if(/^\d/.test(value))return Number(value);
    if(value.includes('十')){const [t,u]=value.split('十');return (digits[t]||1)*10+(digits[u]||0);}
    return digits[value]??1;
  }
  function mentions(text,entries){
    const found=[],source=text.toLowerCase();
    for(const [id,item] of Object.entries(entries)){
      const words=id==='horse'?[...item.words,'马']:item.words;
      for(const term of words){
        for(let at=source.indexOf(term);at>=0;at=source.indexOf(term,at+term.length)){
          if(id==='bird'&&term==='鸟'&&/[瞰视]/.test(source[at+1]||''))continue;
          if(id==='horse'&&(term==='马'&&/^[路上桶克达蹄]/.test(source.slice(at+1))||term==='匹马'))continue;
          if(/[a-z]/.test(term)&&(/[a-z]/.test(source[at-1]||'')||/[a-z]/.test(source[at+term.length]||'')&&!/^(?:s|ren)\b/.test(source.slice(at+term.length))))continue;
          found.push({id,at,end:at+term.length,term});
        }
      }
    }
    found.sort((a,b)=>a.at-b.at||(b.end-b.at)-(a.end-a.at));const picked=[];let until=-1;
    for(const match of found){
      if(match.at<until)continue;
      const prefix=text.slice(0,match.at),qty=prefix.match(/(\d+|[一两二三四五六七八九十]+)\s*(?:个|位|名|只|条|匹|头|辆|把|张|件|棵|本|台|盏|部|副|架|座|瓶|杯|张)?\s*$/);
      const neg=/(?:没有|不要|移除|去掉|不摆|不放|无需|无)\s*(?:任何|一[个只位辆把件张])?\s*$/.test(prefix);
      picked.push({...match,count:qty?numeral(qty[1]):1,explicit:!!qty,negative:neg});until=match.end;
    }return picked;
  }
  function knownSet(text){
    const m=mentions(text,scenes).filter(x=>!x.negative);
    // Longer place names outrank a generic reference to a room or a similar object.
    m.sort((a,b)=>(a.id==='room')-(b.id==='room')||(b.term.length-a.term.length)||a.at-b.at);return m[0]?.id||'';
  }
  function peopleIn(text,total){
    const seq=mentions(text,people),kinds=[],seen=new Set();
    const names=new Set();for(const r of seq){
      if(r.negative)continue;
      const distinctive=/^(?:爸爸|妈妈|父亲|母亲|男子|女子|男孩|女孩|爷爷|奶奶|老爷爷|老奶奶)$/.test(r.term)&&!names.has(r.term);
      if(seen.has(r.id)&&!r.explicit&&!distinctive)continue;
      seen.add(r.id);names.add(r.term);
      for(let i=0;i<Math.min(r.count,maxActors);i++)kinds.push(r.id);
    }
    if(!kinds.length)return /无人|空无一人|无人物|空镜|无人出镜|empty platform/i.test(text)?[]:null;
    while(kinds.length<maxActors&&Number.isFinite(total)&&kinds.filter(k=>!isAnimal(k)).length<total)kinds.push('adult');
    return kinds.slice(0,maxActors);
  }
  function side(text,match,all){
    const before=text.slice(0,match.at).split(/[，。；、,;\n]/).at(-1)||'',after=text.slice(match.end).split(/[，。；、,;\n]/)[0]||'';
    const following=after.match(/^(?:站在|坐在|位于|放在|摆在|停在|在|靠|摆到|放到)\s*(?:画面|场地|舞台)?(左侧|右侧|左边|右边|左前方|右前方|左后方|右后方|前景|后景|背景|中央|中间|画左|画右)/);
    const preceding=before.match(/(?:画面|舞台|场地)?(左侧|右侧|左边|右边|左前方|右前方|左后方|右后方|前景|后景|背景|中央|中间|画左|画右)(?:站着|摆着|放着|站|有|摆放|放置|有一|放|是|为|摆|有两|各有)?\s*(?:\d+|[一两二三四五六七八九十]+)?[位个只匹头辆张把棵本台件架名]?\s*$/);
    const v=following?.[1]||preceding?.[1];if(!v)return null;
    return {x:/左/.test(v)?-2:/右/.test(v)?2:/中/.test(v)?0:undefined,z:/前/.test(v)?-.4:/后|背景/.test(v)?3:undefined,label:v};
  }
  function layoutProps(key){
    const P=scope.JJPrevis,counts={};
    return (scenes[key]?.layout||[]).map(([kind,x,z,yaw=0,y=0])=>{
      const p=P.prop(kind,x,z),n=(counts[kind]||0)+1;counts[kind]=n;
      return {...p,y,yaw,name:propNames[kind]+(n>1?' '+n:''),fromSet:kind+'-'+(n-1)};
    });
  }
  function placeProps(scene,text,records,notes){
    const seen=new Map(),matched=new Map();
    for(const r of records){
      if(r.negative){scene.props=scene.props.filter(p=>p.kind!==r.id);continue;}
      const old=scene.props.filter(p=>p.kind===r.id),pos=side(text,r);
      const explicit=seen.get(r.id)||0, count=r.explicit?Math.min(maxProps,r.count):1;
      const offset=r.explicit?explicit:0;
      if(r.explicit)seen.set(r.id,explicit+count);
      const items=[];
      for(let i=0;i<count;i++){
        const ordinal=offset+i;let p=old[ordinal];
        if(!p){if(scene.props.length>=maxProps){notes.add('已达到 '+maxProps+' 个道具');break;}
          const x=(scene.props.length%2?1:-1)*(1.65+.45*(scene.props.length%3)),z=.55+Math.floor(scene.props.length/3)%5*.65;
          p=scope.JJPrevis.prop(r.id,x,z);if(ordinal)p.name+=' '+(ordinal+1);scene.props.push(p);old.push(p);
        }
        if(pos){if(pos.x!==undefined)p.x=pos.x+i*.48;if(pos.z!==undefined)p.z=pos.z+i*.38;p.y=0;}
        items.push(p);
      }
      const clause=text.slice(0,r.at).split(/[，。；,;\n]/).at(-1)||'';
      const next=text.slice(r.end).split(/[，。；,;\n]/)[0]||'';
      const support=/桌(?:子|面)?上|工作台上|柜台上|吧台上/.test(clause)||/^(?:放在|在|搁在)(?:桌上|桌子上|工作台上|柜台上)/.test(next);
      if(support&&props[r.id].group===everyday){
        const table=scene.props.find(p=>p.kind==='table'||p.kind==='counter');
        if(table)items.forEach((p,i)=>{p.x=table.x+(i-.3)*.19;p.z=table.z;p.y=(table.y||0)+table.h;});
      }
      matched.set(r.id,(matched.get(r.id)||0)+count);
    }return matched;
  }
  const directions='左边|左侧|左方|右边|右侧|右方|左前方|右前方|左后方|右后方|前面|前方|后面|后方|背后|旁边|边上';
  const relativePattern=new RegExp('^(?:站在|坐在|蹲在|停在|摆在|摆到|放在|放到|走到|位于|靠在|在|靠)\\s*(.{1,17}?)(?:的)?('+directions+')');
  function moveTo(o,x,z){
    if(x!==undefined){if(Number.isFinite(o.endX))o.endX+=x-o.x;o.x=x;}
    if(z!==undefined){if(Number.isFinite(o.endZ))o.endZ+=z-o.z;o.z=z;}
  }
  function placeBeside(o,anchor,position,ordinal){
    const {x,z}=anchor,yaw=(anchor.yaw||0)*Math.PI/180;
    const w=anchor.w||.44,d=anchor.d||.42,rx=(Math.abs(w*Math.cos(yaw))+Math.abs(d*Math.sin(yaw)))*.5;
    const rz=(Math.abs(w*Math.sin(yaw))+Math.abs(d*Math.cos(yaw)))*.5;
    const horizontal=/左|右|旁边|边上/.test(position),depth=/前|后|背/.test(position);
    const x1=horizontal?x+(/左/.test(position)?-1:1)*(rx+(o.w||.52)*.5+.08+ordinal*.47):x+ordinal*.41;
    const z1=depth?z+(/前/.test(position)?-1:1)*(rz+(o.d||.36)*.5+.08+ordinal*.45):z+ordinal*.38;
    moveTo(o,+x1.toFixed(3),+z1.toFixed(3));
  }
  function relativeLayout(scene,text){
    const explicit=new Set();
    for(const [entries,list,field] of [[props,scene.props,'kind'],[people,scene.actors,'model']]){
      const used={};for(const m of mentions(text,entries)){
        if(m.negative)continue;
        const off=used[m.id]||0,named=list.filter(o=>o[field]===m.id);
        const fragment=text.slice(m.end).split(/[，。；,;\n]/)[0];
        const relative=fragment.match(relativePattern),absolute=side(text,m);
        let anchor;
        if(relative){
          const p=mentions(relative[1],props).at(-1),a=mentions(relative[1],people).at(-1);
          anchor=(p&&scene.props.find(o=>o.kind===p.id))||(a&&scene.actors.find(o=>o.model===a.id));
        }
        if(!anchor&&!absolute)continue;
        named.slice(off,off+m.count).forEach((o,i)=>{
          if(o===anchor)return;
          if(anchor)placeBeside(o,anchor,relative[2],i);
          explicit.add(o.id);
        });used[m.id]=off+m.count;
      }
    }
    return explicit;
  }
  function customObjects(scene,text,notes,matched){
    const terms=/(?:摆放|放置|放着|放上|摆上|摆着|加入|加上|添加|设置|放|摆|有)\s*(\d+|[一两二三四五六七八九十]+)\s*(?:个|台|座|件|把|辆|盏|架|扇|面|艘)\s*(?:名为|叫作|叫做)?[“「"]?([\u3400-\u9fffA-Za-z0-9·-]{1,24})/g;
    for(const m of text.matchAll(terms)){
      if(/[没不无]/.test(text[m.index-1]||''))continue;
      const name=m[2].split(/(?:然后|随后|旁边|左右|左边|右边|站在|放在|摆在|放到|摆到|和|在|与|并|让|给|靠)/)[0];
      if(!name||name.length>18||mentions(name,props).length||mentions(name,people).length||knownSet(name)||/镜头|机位|相机|灯|光|人物|角色|场景|演员|人|次|动作|角度/.test(name))continue;
      const index=m.index+m[0].indexOf(m[2]),position=side(text,{at:index,end:index+name.length});
      if(scene.props.some(p=>p.role===name))continue;
      const count=Math.min(numeral(m[1]),maxProps-scene.props.length);if(!count){notes.add('已达到 '+maxProps+' 个道具');continue;}
      for(let i=0;i<count;i++){const p=scope.JJPrevis.prop('box',(position?.x??1.6)+i*.90,(position?.z??1));p.name=name+(i?' '+(i+1):'');p.role=name;scene.props.push(p);}
      matched.push(name+' × '+count);notes.add('「'+name+'」已用可改尺寸的方体占位，可以给它绑定外观。');
    }
  }
  function castPlacement(scene,text){
    const used={};for(const r of mentions(text,people)){
      if(r.negative)continue;const pos=side(text,r);if(!pos)continue;
      const group=scene.actors.filter(a=>a.model===r.id),offset=used[r.id]||0;
      group.slice(offset,offset+r.count).forEach((o,i)=>{if(pos.x!==undefined){o.endX+=pos.x+i*.5-o.x;o.x=pos.x+i*.5;}if(pos.z!==undefined){o.endZ+=pos.z+i*.45-o.z;o.z=pos.z+i*.45;}});
      used[r.id]=offset+r.count;
    }
  }
  // Establishing views in stage metres. Keep the roof, approach and foreground
  // readable when opening a new set, before the director chooses a closer shot.
  const establishingViews={
    meadow:[-2.2,2,-6.8,0,1,1.8,43],hillPass:[-.4,2.2,-8.6,0,1.8,2.7,43],
    hayShelter:[-2.6,1.9,-8,.2,1.5,2.5,39],gardenPavilion:[-3.7,2.2,-9,.1,2.45,2.5,40],
    villageWellSet:[3.1,2.25,-6.8,.1,1.45,2.4,43],riceField:[-.7,2.7,-5.8,0,.65,2.2,44],
    fairStall:[-1.1,1.7,-6.6,0,1.12,2.7,44],riverLanding:[-3.5,2.35,-7.8,.5,.8,2.8,43],
    wardrobe:[2.8,1.65,-4.3,-.55,.94,1.8,41],fieldBase:[-1.45,2.2,-7.8,.2,1,2.4,43]
  };
  function establish(shot,key){
    const view=establishingViews[key];if(!view||shot.locked||shot.nativeCamera||shot.motion||shot.move!=='locked')return false;
    [shot.x,shot.y,shot.z,shot.aimX,shot.aimY,shot.aimZ,shot.fov]=view;
    shot.target='';shot.aimTrack=false;return true;
  }
  function buildOne(input,legacy){
    const P=scope.JJPrevis,T=scope.JJFilmTimeline;const text=String(input||'').trim().slice(0,1200);
    const scene=(legacy||P.legacyWords)(text),notes=new Set(),matched=[],key=knownSet(text);
    const stationMove=key==='station'&&scene.shots.some(s=>s.block?.props&&scene.props.some(p=>p.kind==='train'));
    const rail=key==='station'&&scene.props.some(p=>p.kind==='train'&&p.y!=null);
    if(key&&!stationMove&&!rail){scene.props=layoutProps(key);scene.title=scenes[key].label;scene.shots[0].block??={};scene.shots[0].block.place=scenes[key].label;}
    if(key){
      matched.push(scenes[key].label);
      if(establishingViews[key]&&key!=='wardrobe'&&!/夜|昏|暮|黎明|晨|灯|光|暗|剪影/.test(text)){
        const keyLight=scene.lights.find(l=>l.kind==='key');
        if(keyLight)Object.assign(keyLight,P.light('sun'),{id:keyLight.id,x:-4,y:6,z:-3,color:'#fff9ef',power:1.0});
        const fill=scene.lights.find(l=>l.kind==='fill');if(fill)fill.power=.16;
        scene.ambient=.52;
      }
      if(!/特写|近景|中景|全景|俯拍|仰拍|跟拍|焦段|毫米|\d+\s*mm/i.test(text))establish(scene.shots[0],key);
    }
    const records=mentions(text,props).filter(m=>!(m.id==='train'&&text.slice(m.at,m.at+3)==='火车站')&&!(m.id==='car'&&text[m.end]==='站'));
    // Keep an explicit empty stage empty even though the name contains 摄影棚.
    placeProps(scene,text,records,notes);customObjects(scene,text,notes,matched);castPlacement(scene,text);const marked=relativeLayout(scene,text);
    const actorHits=mentions(text,people).filter(m=>!m.negative);
    if(actorHits.length)matched.push([...new Set(scene.actors.map(a=>people[a.model]?.label))].join('、'));
    if(records.some(r=>!r.negative))matched.push([...new Set(records.filter(r=>!r.negative).map(r=>props[r.id].label))].join('、'));
    const rule=scope.JJStagePairs?.recognize(text,scene);
    if(rule){
      if(rule.ok){
        const s=scene.shots[0],span=T.bounds(scene,s),from=.1*span.frames/24,to=.92*span.frames/24;
        if(marked.has(rule.actor.id)&&!marked.has(rule.target.id)&&['pet','offer','handshake'].includes(rule.kind)){
          const p=rule.actor,partner=rule.target,distance=(isAnimal(partner.model)?heights[partner.model]*.35:.23)+heights[p.model]*.32;
          moveTo(partner,p.x+.2,p.z-distance);partner.yaw=0;p.yaw=180;
        }
        const r=scope.JJStagePairs.setInteraction(scene,s,{kind:rule.kind,actor:rule.actor.id,target:rule.target.id,third:rule.third?.id,from,to,arrange:true,lower:/半蹲|蹲下|蹲着|蹲身/.test(text)});
        if(r.ok)matched.push(scope.JJStagePairs.actions[rule.kind].label);else notes.add(r.message);
      }else notes.add(rule.message);
    }
    const duration=text.match(/(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*秒/);
    if(duration&&!scene.shots.some(s=>s.duration<=0))T.resize(scene,limit(numeral(duration[1]),scene.shots.length/24,Math.min(T.maxSeconds,scene.shots.length*60)));
    if(scope.JJOptics){scene.aspect=scope.JJOptics.parseAspect?.(text,scene.aspect)||scene.aspect;scope.JJOptics.applyBrief?.(scene,text);}
    if(!matched.length)notes.add('这段描述暂时没有对应的场景、人物或道具词，原文保留在拍摄意图中。');
    if(text){scene.intent=text;if(!scene.shots[0].block?.action&&!stationMove){scene.shots[0].block??={};scene.shots[0].block.action=text.slice(0,900);}}
    return {scene,matched,notes:[...notes]};
  }
  function sceneClauses(text){
    const cuts=/(?:[，,；;。]\s*)?(?:(?:然后|随后|接着|再)?(?:切换到|转场到|转场至|切至|切到|转到)|(?:随后|接着)来到|(?:下一镜|下一场)(?:在|来到))\s*/g;
    const portions=[];let begin=0;
    for(const hit of text.matchAll(cuts)){
      const next=hit.index+hit[0].length;
      if(!knownSet(text.slice(next,next+22).split(/[，,；;。]/)[0]))continue;
      const before=text.slice(begin,hit.index).trim();if(before)portions.push(before);begin=next;
    }
    const tail=text.slice(begin).trim();if(tail)portions.push(tail);return portions;
  }
  function build(input,legacy){
    const text=String(input||'').trim().slice(0,1200),parts=sceneClauses(text);
    if(parts.length<2)return buildOne(text,legacy);
    const P=scope.JJPrevis,T=scope.JJFilmTimeline,notes=new Set(),matched=new Set(),sources=[];
    let previous=[];
    for(const part of parts.slice(0,T.maxShots)){
      const inherited=previous.length&&!mentions(part,people).length&&!/无人|空镜|一人|两人|双人|\d人/.test(part)?previous.map(a=>people[a.model].label):[];
      const count={};for(const n of inherited)count[n]=(count[n]||0)+1;
      const hint=Object.entries(count).map(([k,n])=>n+'个'+k).join('、');
      const r=buildOne(part+(hint?'，'+hint:''),legacy);r.scene.intent=part;
      if(r.scene.shots[0].block?.action===part+'，'+hint)r.scene.shots[0].block.action=part;
      previous=r.scene.actors;sources.push(r.scene);r.matched.forEach(m=>matched.add(m));r.notes.forEach(n=>notes.add(n));
    }
    const scene={...sources[0],title:[...new Set(sources.map(s=>s.title))].join(' → '),intent:text,actors:[],props:[],shots:[]};
    const ground=Math.min(...sources.map(s=>s.groundY||0));scene.groundY=ground;
    const pool={actors:new Map(),props:new Map()},records=[];
    for(const sub of sources){
      if(records.length>=T.maxShots)break;
      const ids=new Map();
      for(const [group,field,cap] of [['actors','model',maxActors],['props','kind',maxProps]]){
        const counts=new Map();
        for(const o of sub[group]){
          const n=counts.get(o[field])||0;counts.set(o[field],n+1);
          const key=o[field]+'#'+(group==='props'?(o.role||'')+'#':'')+n;let shared=pool[group].get(key);
          if(!shared){
            if(scene[group].length>=cap){notes.add('超出全片'+cap+(group==='actors'?'位角色':'个道具')+'的部分已省略。');continue;}
            shared={...o};if(group==='actors')shared.name=(o.model==='adult'?'演员':people[o.model].label)+P.names[scene[group].length];
            pool[group].set(key,shared);scene[group].push(shared);
          }
          ids.set(o.id,shared.id);
        }
      }
      for(const original of sub.shots){
        if(records.length===T.maxShots)break;records.push({sub,original,ids});scene.shots.push(P.copy(original));
      }
    }
    for(let i=0;i<records.length;i++){
      const {sub,original,ids}=records[i],s=scene.shots[i],bl=s.block??={},dy=ground-(sub.groundY||0);
      s.name=sub.title+(sub.shots.length>1?' · '+s.name:'');bl.place||=sub.title;
      for(const k of ['target','focusTarget','focusEndTarget'])if(s[k])s[k]=ids.get(s[k])||'';
      if(s.focusPoint)s.focusPoint.y+=dy;s.y+=dy;s.aimY+=dy;
      for(const [group,local] of [['actors','cast'],['props','props']]){
        const found=new Set();bl[local]={};
        for(const o of sub[group]){
          const id=ids.get(o.id);if(!id)continue;
          const {start,end}=T.endpoints(sub,original,o);found.add(id);
          const rec={visible:start.visible,x:start.x,y:(start.y||0)+dy,z:start.z,endX:end.x,endZ:end.z,yaw:start.yaw,endYaw:end.yaw};
          if(group==='actors')Object.assign(rec,{pose:start.pose,rig:{...start.rig},endRig:{...end.rig}});
          bl[local][id]=rec;
        }
        for(const o of scene[group])if(!found.has(o.id))bl[local][o.id]={visible:false};
      }
      if(s.interactions){s.interactions=s.interactions.filter(e=>ids.has(e.actor)&&ids.has(e.target)&&(!e.third||ids.has(e.third))).map(e=>({...e,actor:ids.get(e.actor),target:ids.get(e.target),...(e.third?{third:ids.get(e.third)}:{})}));if(!s.interactions.length)delete s.interactions;}
    }
    if(parts.length>T.maxShots||sources.reduce((n,s)=>n+s.shots.length,0)>T.maxShots)notes.add('已编排前 '+T.maxShots+' 个镜头。');
    const total=text.match(/(?:共|总长|全片|总时长|总计)\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*秒/);
    scene.duration=T.duration(scene);
    if(total||scene.duration>T.maxSeconds)T.resize(scene,limit(total?numeral(total[1]):T.maxSeconds,scene.shots.length/T.FPS,Math.min(T.maxSeconds,scene.shots.length*T.maxShotSeconds)));
    const aspect=scope.JJOptics?.parseAspect?.(text,scene.aspect);if(aspect)scene.aspect=aspect;
    records.forEach(({sub},i)=>scope.JJShotLighting.stage(scene,scene.shots[i],{setKey:knownSet(sub.intent)||knownSet(sub.title),text:sub.intent,previousShot:scene.shots[i-1]}));
    matched.add(scene.shots.length+' 个镜头');notes.add('各镜的布景、机位、出镜角色、互动与灯光已分别排好。');
    return {scene,matched:[...matched],notes:[...notes]};
  }
  const api={people,props,scenes,establish,poseStyles,actorsNames,propNames,propDims,setNames,heights,seated,maxProps,maxActors,isAnimal,
    peopleIn,knownSet,build,layoutProps,mentions,placeBeside,positionInText:side,
    dressScriptSet(key,text){
      const stage={props:layoutProps(key),actors:[]},notes=new Set();
      const hits=mentions(text,props).filter(m=>!(m.id==='train'&&text.slice(m.at,m.at+3)==='火车站')&&!(m.id==='car'&&text[m.end]==='站'));
      placeProps(stage,text,hits,notes);customObjects(stage,text,notes,[]);relativeLayout(stage,text);
      return {props:stage.props,notes:[...notes]};
    },
    interactionEditor:(...args)=>scope.JJStagePairs.interactionEditor(...args),applyEditor:(...args)=>scope.JJStagePairs.applyEditor(...args),
    describe:(...args)=>scope.JJStagePairs.describe(...args),dropActor:(...args)=>scope.JJStagePairs.dropActor(...args),
    setInteraction:(...args)=>scope.JJStagePairs.setInteraction(...args),removeInteraction:(...args)=>scope.JJStagePairs.removeInteraction(...args),
    modelChangeIssue:(...args)=>scope.JJStagePairs.modelChangeIssue(...args),
    get actions(){return scope.JJStagePairs.actions;}
  };
  scope.JJSets=Object.freeze(api);
})(window);
