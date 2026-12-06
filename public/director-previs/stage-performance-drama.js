/* Original blocking for four dramatic genres. Times are fractions of the active take. */
(function(scope){
  'use strict';
  scope.MomoDramaPerformances=[
    {
      id:'mystery-listen',theme:'悬疑探案',name:'侧耳辨声',shotLabel:'侧前耳肩中近景',
      cn:'停住动作，侧首把一手拢到耳旁，迟疑片刻再转向声源',en:'freezes, turns one ear toward a sound, cups it with one hand, then looks toward its source',
      framing:{angle:-34,elevation:.81,bottom:.40,top:1.08,halfWidth:.32,fov:28},
      beats:[
        [.20,{headYaw:-29,lean:6,armL:15,elbowL:22}],
        [.38,{headYaw:-38,armL:64,elbowL:98,armSweepL:39,foreSweepL:-61,lean:10}],
        [.68,{headYaw:-37,armL:66,elbowL:98,armSweepL:40,foreSweepL:-61,lean:11}],
        [.83,{headYaw:24,armL:32,elbowL:48,headPitch:-8,lean:-4}]]
    },{
      id:'mystery-trace',theme:'悬疑探案',name:'循迹比对',shotLabel:'斜上方全身带手',
      cn:'垂眼发现痕迹，屈膝俯身，沿痕迹比划，再抬头望向其延伸处',en:'spots a trail, crouches to trace it with one hand and raises the gaze along its path',
      framing:{angle:43,elevation:1.25,bottom:-.06,top:1.04,halfWidth:.42,fov:36},
      beats:[
        [.16,{headPitch:31,lean:12,hipBend:16,kneeL:22,kneeR:23}],
        [.39,{headPitch:24,headYaw:-20,lean:27,hipBend:63,kneeL:93,kneeR:96,armR:24,elbowR:7,armL:28,elbowL:47}],
        [.65,{headPitch:15,headYaw:26,lean:23,hipBend:58,kneeL:87,kneeR:90,armR:61,elbowR:4,armSweepR:42,armL:23,elbowL:44}],
        [.83,{headPitch:-6,headYaw:31,lean:8,hipBend:24,kneeL:34,kneeR:33,armR:45,armSweepR:29}]]
    },{
      id:'mystery-silence',theme:'悬疑探案',name:'示意噤声',shotLabel:'正侧双手近景',
      cn:'猛然回头，一手抬掌示停，另一手靠近唇边，凝神听动静',en:'turns sharply, raises a stopping palm, draws the other hand to the lips and listens',
      framing:{angle:17,elevation:.85,bottom:.36,top:1.08,halfWidth:.45,fov:28},
      beats:[
        [.19,{headYaw:42,headPitch:-7,armL:19,elbowL:41}],
        [.34,{headYaw:26,armR:77,elbowR:19,armSweepR:37,foreSweepR:9,armL:52,elbowL:86,foreSweepL:-50}],
        [.65,{headYaw:3,armR:65,elbowR:22,armSweepR:37,armL:62,elbowL:92,foreSweepL:-58,headPitch:4}],
        [.86,{headYaw:-26,armR:38,elbowR:24,armL:51,elbowL:68,foreSweepL:-40}]]
    },{
      id:'wild-footing',theme:'荒野探险',name:'探步稳身',shotLabel:'侧前低位全身',
      cn:'低头探脚下，双臂先后张开，一侧膝盖抬起又放下，重心渐稳',en:'looks down, lifts one knee, spreads the arms for balance and settles the foot again',
      framing:{angle:47,elevation:.32,bottom:-.07,top:1.08,halfWidth:.57,fov:37},
      beats:[
        [.17,{headPitch:27,hipBend:12,kneeL:22,kneeR:15,lean:8}],
        [.39,{headPitch:18,kneeL:64,kneeR:12,hipBend:21,armL:74,armSweepL:60,armR:32,armSweepR:50,elbowR:20}],
        [.59,{headPitch:9,kneeL:52,kneeR:17,hipBend:16,armL:58,armSweepL:67,armR:86,armSweepR:68,lean:-6}],
        [.81,{headPitch:6,kneeL:19,kneeR:15,armL:41,armSweepL:63,armR:47,armSweepR:70}]]
    },{
      id:'wild-branches',theme:'荒野探险',name:'拨枝探路',shotLabel:'斜前半身',
      cn:'抬臂护额，分开眼前的枝叶，探身向前张望，再收手直身',en:'shields the brow, parts foliage, leans into the opening to look and draws the arms back',
      framing:{angle:-26,elevation:.68,bottom:.23,top:1.16,halfWidth:.53,fov:32},
      beats:[
        [.18,{armL:98,elbowL:42,foreSweepL:-51,headPitch:12,lean:9}],
        [.40,{armL:114,elbowL:28,armSweepL:54,foreSweepL:43,armR:67,elbowR:30,armSweepR:18,headPitch:9}],
        [.67,{armL:106,armSweepL:63,elbowL:24,armR:72,elbowR:16,armSweepR:63,lean:21,hipBend:13,headYaw:23,headPitch:-10}],
        [.84,{armL:53,armSweepL:53,armR:39,armSweepR:40,headYaw:-13,lean:7}]]
    },{
      id:'wild-beacon',theme:'荒野探险',name:'向远处挥手',shotLabel:'低位仰拍大半身',
      cn:'发现远处同伴，一臂举过头顶左右示意，另一手在胸前稳住身体',en:'spots a distant companion, raises one arm high and waves in a broad arc',
      framing:{angle:-12,elevation:.36,bottom:.12,top:1.28,halfWidth:.47,fov:33},
      beats:[
        [.17,{headYaw:-26,headPitch:-18,armR:49,elbowR:24,armL:29,elbowL:40}],
        [.37,{headYaw:-18,headPitch:-17,armR:146,armSweepR:44,elbowR:12,foreSweepR:66,armL:38,elbowL:70,foreSweepL:-42}],
        [.59,{headYaw:-12,headPitch:-16,armR:149,armSweepR:8,elbowR:40,foreSweepR:-66,armL:35,elbowL:63,foreSweepL:-36}],
        [.78,{headYaw:-6,headPitch:-14,armR:138,armSweepR:52,elbowR:16,foreSweepR:70,armL:26,elbowL:41}]]
    },{
      id:'musical-canon',theme:'舞台歌舞',name:'双臂逐拍展开',shotLabel:'正面全身',
      cn:'左臂领拍，右臂晚一拍追上，一高一低展开，再交替收回',en:'leads with the left arm, answers a beat later with the right, opens on a diagonal and recovers',
      framing:{angle:4,elevation:.54,bottom:-.06,top:1.25,halfWidth:.60,fov:37},
      beats:[
        [.19,{armL:80,armSweepL:63,elbowL:14,armR:22,elbowR:49,foreSweepR:-37,headYaw:-19}],
        [.37,{armL:137,armSweepL:55,elbowL:9,armR:73,armSweepR:62,elbowR:22,headPitch:-13}],
        [.62,{armL:61,armSweepL:67,elbowL:13,armR:138,armSweepR:55,elbowR:9,headYaw:23,headPitch:-10}],
        [.81,{armL:22,elbowL:37,foreSweepL:-25,armR:72,armSweepR:63,elbowR:14}]]
    },{
      id:'musical-accent',theme:'舞台歌舞',name:'收身击拍',shotLabel:'斜前全身看重拍',
      cn:'两拍屈膝内收，重拍时挺身向两侧打开展臂，在空中定住轮廓',en:'contracts into bent knees for two counts, opens both arms on the accent and holds the silhouette',
      framing:{angle:21,elevation:.45,bottom:-.07,top:1.12,halfWidth:.61,fov:36},
      beats:[
        [.19,{kneeL:31,kneeR:34,hipBend:20,lean:12,armL:35,armR:35,elbowL:73,elbowR:76,foreSweepL:-64,foreSweepR:-64}],
        [.44,{kneeL:61,kneeR:58,hipBend:37,lean:19,headPitch:20,armL:48,armR:49,elbowL:78,elbowR:78,foreSweepL:-69,foreSweepR:-68}],
        [.54,{kneeL:7,kneeR:6,headPitch:-13,armL:94,armR:94,elbowL:8,elbowR:8,armSweepL:74,armSweepR:74,foreSweepL:66,foreSweepR:64}],
        [.79,{kneeL:8,kneeR:8,headPitch:-11,armL:93,armR:91,elbowL:10,elbowR:10,armSweepL:73,armSweepR:73,foreSweepL:66,foreSweepR:65}]]
    },{
      id:'musical-curtain',theme:'舞台歌舞',name:'领谢幕礼',shotLabel:'观众席平视全身',
      cn:'向一侧展手致意，单手回到胸前深鞠躬，再起身望向观众',en:'presents the side of the stage, brings one hand to the chest, bows deeply and rises to face the audience',
      framing:{angle:9,elevation:.62,bottom:-.06,top:1.10,halfWidth:.51,fov:35},
      beats:[
        [.18,{armR:74,elbowR:16,armSweepR:70,headYaw:35,armL:23,elbowL:58,foreSweepL:-31}],
        [.39,{armR:38,elbowR:67,foreSweepR:-64,armL:15,headYaw:3,lean:9,hipBend:13}],
        [.61,{armR:45,elbowR:65,foreSweepR:-60,armL:9,headPitch:22,lean:25,hipBend:38,kneeL:18,kneeR:18}],
        [.86,{armR:35,elbowR:57,foreSweepR:-52,armL:14,lean:5,headPitch:-9}]]
    },{
      id:'silent-wall',theme:'默片喜剧',name:'碰见空气墙',shotLabel:'正侧面看掌与脸',
      cn:'两手向前探，像碰到透明墙一般骤停，身子往后缩，再用一手试探',en:'reaches forward, stops against an invisible pane, recoils and cautiously tests it with one hand',
      framing:{angle:56,elevation:.62,bottom:.10,top:1.10,halfWidth:.48,fov:34},
      beats:[
        [.21,{armL:45,elbowL:25,armR:55,elbowR:27,lean:13,headPitch:-4}],
        [.38,{armL:84,armR:85,elbowL:6,elbowR:8,armSweepL:14,armSweepR:15,lean:15}],
        [.52,{armL:74,armR:72,elbowL:52,elbowR:59,armSweepL:20,armSweepR:22,lean:-16,kneeL:31,kneeR:29,headPitch:-13}],
        [.79,{armR:78,elbowR:11,armL:28,elbowL:67,foreSweepL:-35,headYaw:14,lean:9}]]
    },{
      id:'silent-doubletake',theme:'默片喜剧',name:'慢半拍回头',shotLabel:'正面胸像留两侧',
      cn:'眼随头往一侧瞥过，若无其事转正，停一拍后猛回头，两手惊得扬起',en:'glances aside, looks front, pauses, then snaps back with both hands raised in surprise',
      framing:{angle:3,elevation:.84,bottom:.35,top:1.10,halfWidth:.46,fov:29},
      beats:[
        [.21,{headYaw:37,armL:12,elbowL:15}],
        [.46,{headYaw:2,headPitch:6,armL:13,elbowL:15}],
        [.58,{headYaw:58,headPitch:-13,armL:62,armR:69,elbowL:68,elbowR:60,armSweepL:40,armSweepR:36,lean:-12}],
        [.78,{headYaw:51,headPitch:-10,armL:54,armR:59,elbowL:66,elbowR:59,armSweepL:33,armSweepR:35,lean:-8}]]
    },{
      id:'silent-search',theme:'默片喜剧',name:'上下找口袋',shotLabel:'正面大半身',
      cn:'先拍胸前，再低头摸向两侧腰际，找遍以后摊手望向观众',en:'pats the chest, searches each side of the waist, then spreads empty hands toward the audience',
      framing:{angle:14,elevation:.68,bottom:.15,top:1.07,halfWidth:.49,fov:32},
      beats:[
        [.21,{armL:46,elbowL:71,foreSweepL:-63,armR:51,elbowR:74,foreSweepR:-62,headPitch:22}],
        [.44,{armL:14,elbowL:36,foreSweepL:-36,armR:21,elbowR:41,foreSweepR:-36,headYaw:-34,headPitch:29,lean:15}],
        [.61,{armR:12,elbowR:32,foreSweepR:-32,armL:29,elbowL:48,foreSweepL:-38,headYaw:32,headPitch:26,lean:12}],
        [.81,{armL:52,armR:49,elbowL:49,elbowR:56,armSweepL:62,armSweepR:63,foreSweepL:64,foreSweepR:64,headPitch:-10}]]
    }
  ];
})(globalThis);
