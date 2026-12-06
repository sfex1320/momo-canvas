/* Choreography is normalized to shot duration. Scene descriptions name implied props for downstream prompts. */
(function(scope){
  'use strict';
  scope.MomoWorldPerformances=[
    {
      id:'tech-spread',name:'分展悬屏',theme:'科技',shotLabel:'正面双手同框',
      cn:'双手在胸前碰到虚拟界面，左右推开两栏，目光逐栏确认，然后合拢界面',en:'brings both hands to an imaginary display, spreads its panels apart, scans them and folds them back together',
      framing:{angle:10,elevation:.73,bottom:.36,top:1.07,halfWidth:.54,fov:29},
      beats:[
        [.18,{armL:61,armR:64,elbowL:44,elbowR:42,foreSweepL:-46,foreSweepR:-48,headPitch:6}],
        [.4,{armL:81,armR:84,elbowL:16,elbowR:14,armSweepL:36,armSweepR:40,foreSweepL:68,foreSweepR:69,headYaw:-22}],
        [.67,{armL:83,armR:84,elbowL:15,elbowR:14,armSweepL:39,armSweepR:40,foreSweepL:67,foreSweepR:72,headYaw:27}],
        [.84,{armL:56,armR:60,elbowL:40,elbowR:42,foreSweepL:-38,foreSweepR:-46,headPitch:8}]]
    },{
      id:'tech-scan',name:'掌纹核验',theme:'科技',shotLabel:'掌侧斜拍中近景',
      cn:'转向读取器，抬起右掌定住等待扫描，听到提示后点头撤手',en:'turns to a palm scanner, holds the right palm steady for a reading, nods at the signal and withdraws the hand',
      framing:{angle:-34,elevation:.76,bottom:.34,top:1.08,halfWidth:.34,fov:26},
      beats:[
        [.16,{headYaw:-21,armR:29,elbowR:34}],
        [.33,{armR:82,elbowR:28,armSweepR:14,foreSweepR:9,headYaw:-12,lean:5}],
        [.72,{armR:82,elbowR:28,armSweepR:14,foreSweepR:9,headYaw:-12,headPitch:12,lean:5}],
        [.84,{armR:43,elbowR:46,headPitch:6}]]
    },{
      id:'tech-teleoperation',name:'双控联调',theme:'科技',shotLabel:'侧前略俯看双臂',
      cn:'俯身握住两侧控制柄，左手前送、右手后收，抬头核对屏幕，再把双柄推回中位',en:'leans into paired hand controllers, pushes the left one while pulling the right, checks the display and returns the controls to neutral',
      framing:{angle:43,elevation:1.04,bottom:.25,top:1.05,halfWidth:.36,fov:32},
      beats:[
        [.2,{lean:15,headPitch:22,armL:42,armR:44,elbowL:31,elbowR:29,armSweepL:10,armSweepR:10}],
        [.48,{lean:16,headPitch:8,armL:74,elbowL:5,armR:18,elbowR:66,armSweepL:8,armSweepR:9}],
        [.67,{lean:11,headPitch:-13,headYaw:19,armL:71,elbowL:6,armR:20,elbowR:63}],
        [.84,{lean:9,armL:38,armR:40,elbowL:34,elbowR:35,headPitch:8}]]
    },{
      id:'mech-boot',name:'逐节上电',theme:'机甲',shotLabel:'斜前低位全身',
      cn:'机体先沉肩屈膝，右臂单独通电抬起，左臂稍后展开，最后整机直立锁止',en:'the chassis dips, the right arm powers up alone, the left arm follows a beat later, and the entire frame locks upright',
      framing:{angle:-30,elevation:.30,bottom:-.08,top:1.09,halfWidth:.46,fov:39},
      beats:[
        [.18,{lean:22,headPitch:29,hipBend:44,kneeL:77,kneeR:78}],
        [.36,{lean:20,headPitch:20,hipBend:42,kneeL:75,kneeR:76,armR:83,elbowR:78,armSweepR:50,foreSweepR:38}],
        [.55,{lean:16,headPitch:11,hipBend:29,kneeL:61,kneeR:60,armR:83,elbowR:78,armSweepR:50,foreSweepR:38,armL:80,elbowL:76,armSweepL:49,foreSweepL:38}],
        [.76,{headPitch:-8,armL:54,armR:56,elbowL:31,elbowR:30,armSweepL:71,armSweepR:72,foreSweepL:54,foreSweepR:55}]]
    },{
      id:'mech-lift',name:'负重升架',theme:'机甲',shotLabel:'低侧全身保留落脚',
      cn:'机体压低重心，双臂承住想象中的重构件，缓慢顶起到肩上方，停稳后卸下',en:'the mech lowers its center of gravity, takes the load of an imagined crossbeam, raises it above shoulder height, steadies it and sets it down',
      framing:{angle:44,elevation:.31,bottom:-.06,top:1.28,halfWidth:.48,fov:39},
      beats:[
        [.21,{hipBend:61,kneeL:107,kneeR:102,lean:21,armL:31,armR:31,elbowL:68,elbowR:68,headPitch:22}],
        [.44,{hipBend:43,kneeL:79,kneeR:78,lean:13,armL:73,armR:72,elbowL:71,elbowR:70,armSweepL:26,armSweepR:26}],
        [.71,{hipBend:8,kneeL:16,kneeR:13,armL:131,armR:129,elbowL:30,elbowR:32,armSweepL:13,armSweepR:14,headPitch:-18}],
        [.86,{hipBend:32,kneeL:55,kneeR:57,lean:12,armL:60,armR:58,elbowL:64,elbowR:66,headPitch:10}]]
    },{
      id:'mech-dock',name:'双臂对接',theme:'机甲',shotLabel:'正前偏侧对称中景',
      cn:'左臂水平送出作定位，右臂从外侧缓缓合入，两臂对齐停住，再分两拍解锁回收',en:'extends the left manipulator as a guide, brings the right in from outside, holds alignment and releases the arms in sequence',
      framing:{angle:16,elevation:.64,bottom:.25,top:1.06,halfWidth:.48,fov:32},
      beats:[
        [.19,{armL:88,elbowL:4,armSweepL:-9,foreSweepL:-13,headYaw:15}],
        [.42,{armL:88,elbowL:4,armSweepL:-9,foreSweepL:-13,armR:82,armSweepR:55,elbowR:31,foreSweepR:42,headYaw:-14}],
        [.66,{armL:88,elbowL:4,armSweepL:-9,foreSweepL:-13,armR:85,elbowR:10,armSweepR:-8,foreSweepR:-24,headPitch:11}],
        [.83,{armL:87,elbowL:5,armSweepL:-9,foreSweepL:-13,armR:33,elbowR:47,armSweepR:36,headYaw:12}]]
    },{
      id:'court-petition',name:'低眉呈折',theme:'宫斗',shotLabel:'平视侧前看手与脸',
      cn:'垂目将奏折平托在胸前，略屈膝再将双手朝上位呈出，静候片刻后收手',en:'lowers the gaze, supports an imagined memorial in both hands, dips the knees, offers it forward and waits before withdrawing',
      framing:{angle:38,elevation:.71,bottom:.18,top:1.07,halfWidth:.36,fov:31},
      beats:[
        [.18,{headPitch:21,armL:33,armR:35,elbowL:61,elbowR:60,foreSweepL:-30,foreSweepR:-30}],
        [.41,{lean:13,headPitch:25,hipBend:25,kneeL:49,kneeR:48,armL:55,armR:55,elbowL:35,elbowR:35,foreSweepL:-25,foreSweepR:-25}],
        [.69,{lean:14,headPitch:27,hipBend:27,kneeL:51,kneeR:50,armL:76,armR:76,elbowL:17,elbowR:17,foreSweepL:-23,foreSweepR:-23}],
        [.85,{lean:6,headPitch:18,hipBend:10,kneeL:21,kneeR:20,armL:39,armR:40,elbowL:56,elbowR:56,foreSweepL:-29,foreSweepR:-30}]]
    },{
      id:'court-aside',name:'掩袖侧听',theme:'宫斗',shotLabel:'斜前近景见侧脸',
      cn:'左袖抬到唇边，脸微微别向一侧，静听身后话音，随后垂袖敛目',en:'raises a sleeve to the lips, turns the face aside, listens to a voice behind and lowers the sleeve with eyes down',
      framing:{angle:36,elevation:.87,bottom:.48,top:1.06,halfWidth:.30,fov:25},
      beats:[
        [.19,{armL:44,elbowL:65,foreSweepL:-42,headYaw:-8,armR:12}],
        [.4,{armL:60,elbowL:50,armSweepL:9,foreSweepL:-100,headYaw:-21,armR:15,elbowR:32}],
        [.7,{armL:60,elbowL:51,armSweepL:9,foreSweepL:-99,headYaw:-29,headPitch:6,armR:15,elbowR:30}],
        [.85,{armL:46,elbowL:62,foreSweepL:-42,headYaw:-17,headPitch:16}]]
    },{
      id:'court-tea',name:'奉茶探意',theme:'宫斗',shotLabel:'侧前中近景看递茶',
      cn:'一手托底、一手扶住想象中的茶盏，缓缓递向对座，停手察看对方反应，再把茶盏收回',en:'supports an imagined teacup from below, steadies it with the other hand, offers it toward a seated counterpart, reads their response and withdraws',
      framing:{angle:-49,elevation:.83,bottom:.28,top:1.06,halfWidth:.34,fov:28},
      beats:[
        [.18,{headPitch:19,armL:29,armR:51,elbowL:59,elbowR:56,foreSweepL:-41,foreSweepR:-48}],
        [.42,{lean:12,headPitch:11,armL:61,armR:72,elbowL:26,elbowR:24,armSweepL:-8,armSweepR:-7,foreSweepL:-28,foreSweepR:-37}],
        [.66,{lean:12,headPitch:-6,headYaw:-15,armL:61,armR:72,elbowL:26,elbowR:24,armSweepL:-8,armSweepR:-7,foreSweepL:-28,foreSweepR:-37}],
        [.85,{armL:38,armR:55,elbowL:46,elbowR:48,foreSweepL:-34,foreSweepR:-43,headPitch:12}]]
    },{
      id:'urban-hail',name:'街口招车',theme:'都市',shotLabel:'路侧斜拍半身见手',
      cn:'探身看向车流，高举右手向来车左右招手，等车靠近时把手放低',en:'leans toward traffic, raises the right hand and waves to an approaching cab before lowering it',
      framing:{angle:-31,elevation:.71,bottom:.12,top:1.35,halfWidth:.45,fov:32},
      beats:[
        [.19,{lean:7,headYaw:-35,headPitch:-4,armR:41,armSweepR:34}],
        [.38,{headYaw:-30,armR:143,elbowR:17,armSweepR:42,foreSweepR:60,lean:4}],
        [.53,{headYaw:-19,armR:138,elbowR:27,armSweepR:32,foreSweepR:-46,lean:4}],
        [.7,{headYaw:-24,armR:145,elbowR:17,armSweepR:43,foreSweepR:60}]]
    },{
      id:'urban-elevator',name:'电梯让行',theme:'都市',shotLabel:'门侧中全景留空',
      cn:'朝门口侧首，伸出左臂挡住门沿，右手向空处示意先行，待人走过再收臂',en:'turns toward the elevator opening, holds the door with the left arm, gestures the other person through and releases the door',
      framing:{angle:26,elevation:.74,bottom:.09,top:1.06,halfWidth:.54,fov:35},
      beats:[
        [.18,{headYaw:35,armL:45,armSweepL:64,elbowL:14}],
        [.37,{headYaw:-22,armL:87,armSweepL:76,elbowL:6,foreSweepL:72,armR:29,elbowR:49,foreSweepR:-20}],
        [.64,{headYaw:-39,armL:87,armSweepL:76,elbowL:6,foreSweepL:72,armR:65,elbowR:16,armSweepR:29,foreSweepR:54}],
        [.84,{headYaw:23,armL:64,armSweepL:61,elbowL:12,foreSweepL:51,armR:14,elbowR:10}]]
    },{
      id:'urban-call',name:'站台接听',theme:'都市',shotLabel:'斜侧近景见抬手',
      cn:'低头看手机，抬到耳边接听，忽然转头看向进站方向，再放下手机',en:'checks an imagined phone, raises it to the ear, turns suddenly toward the arriving train and lowers it again',
      framing:{angle:-33,elevation:.90,bottom:.35,top:1.07,halfWidth:.32,fov:27},
      beats:[
        [.18,{headPitch:22,armR:49,elbowR:58,foreSweepR:-22}],
        [.36,{headPitch:2,armR:78,elbowR:145,armSweepR:-35,foreSweepR:-5}],
        [.67,{headYaw:32,headPitch:-6,armR:79,elbowR:144,armSweepR:-34,foreSweepR:-5}],
        [.84,{headYaw:22,armR:38,elbowR:59,foreSweepR:-21}]]
    }
  ];
})(globalThis);

