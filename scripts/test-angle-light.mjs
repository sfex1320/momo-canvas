// 几何与提示词回归：不启动桌面、不访问模型。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
async function load(entry){const r=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'cjs'});const m={exports:{}};new Function('module','exports','require',r.outputFiles[0].text)(m,m.exports,require);return m.exports;}
const c=await load('src/core/cameraLight.ts');
assert.equal(typeof c.dragSpherePoint,'function','需要直接操纵的球面反投影');
let geometry=0;
for(const az of [-180,-150,-91,-90,-89,-45,0,45,89,90,91,150,180])for(const el of [-60,-30,0,30,60,85]){
 const p=c.projectSpherePoint(az,el);
 for(const [dx,dy] of [[-.008,0],[.008,0],[0,-.008],[0,.008]]){
  const v=c.dragSpherePoint(az,el,dx,dy,85),q=c.projectSpherePoint(v.az,v.el);
  assert.ok(Number.isFinite(v.az)&&Number.isFinite(v.el));
  if(dx)assert.ok((q.x-p.x)*dx>=-1e-9,`${az}/${el} 水平方向反转`);
  if(dy)assert.ok((q.y-p.y)*dy>=-1e-9,`${az}/${el} 垂直方向反转`);
  // 可达投影必须逐点跟手；球面轮廓/仰角上限外只能停在边界。
  const x=p.x+dx,y=p.y+dy;
  if(x*x+y*y<1&&Math.abs(y)<Math.sin(85*Math.PI/180)){
   assert.ok(Math.abs(q.x-x)<1e-8&&Math.abs(q.y-y)<1e-8,`${az}/${el} 投影未跟手`);
  }
  assert.ok(Math.hypot(q.x-p.x,q.y-p.y)<.13,'侧面/顶部不能跳到对侧');geometry++;
 }
}
const legacyLight={status:'idle',azimuth:150,elevation:30,brightness:50,color:'',rim:false,smart:false,results:[],picked:0};
for(const az of [80,-80,100,-100]){
 const origin={az,el:0},direction=Math.sign(az),start=c.projectSpherePoint(az,0);
 const rim=c.advanceSphereDrag(origin,direction*.1,0);assert.ok(Math.abs(Math.abs(rim.az)-90)<1e-5);
 const cross=c.advanceSphereDrag(origin,-direction*.02,0),point=c.projectSpherePoint(cross.az,cross.el);
 assert.ok(Math.cos(cross.az*Math.PI/180)*Math.cos(az*Math.PI/180)<0,'侧面可连续进入另一半球');
 assert.ok(Math.abs(point.x-(start.x-direction*.02))<1e-8,'越过侧面后仍投影跟手');
}
const legacyAngle={status:'idle',preset:'custom',yaw:150,pitch:30,shot:2,results:[],picked:0};
// 修前函数生成的 SHA-256 固定夹具，无需依赖本机临时目录。
const snapshots=JSON.parse(await readFile(new URL('./fixtures/angle-light-legacy.json',import.meta.url),'utf8'));
const hash=s=>createHash('sha256').update(s).digest('hex');
for(const v of snapshots){
 const build=v.kind==='relight'?c.buildRelightPrompt:c.buildAnglePrompt;
 assert.equal(hash(build(v.data,v.extra)),v.sha256,'旧提示词必须逐字不变');
 const d=v.kind==='relight'?{...v.data,auxiliaryLights:[],mainLight:{enabled:true,preset:'daylight',occlusion:'none'}}:{...v.data,foregroundOcclusion:'none',foregroundObject:'树叶'};
 assert.equal(hash(build(d,v.extra)),v.sha256,'缺省扩展必须逐字兼容');
}
const lights=[{id:'a',enabled:true,name:'暖光',azimuth:-120,elevation:35,brightness:25,color:'#FFD9A0',preset:'candle',occlusion:'partial',occluder:'百叶窗'}, {id:'b',enabled:true,name:'反射',azimuth:75,elevation:-20,brightness:65,color:'',preset:'reflector',occlusion:'strong',occluder:'人物'}, {id:'c',enabled:false,name:'关闭灯',azimuth:0,elevation:0,brightness:99,color:'',preset:'neon'}];
const prompt=c.buildRelightPrompt({...legacyLight,auxiliaryLights:lights,mainLight:{preset:'window',occlusion:'partial',occluder:'树叶'}},['保持纹理']);
for(const word of ['主光','窗光','树叶','二级','暖光','烛光','25%','-120°','35°','#FFD9A0','局部遮挡','百叶窗','三级','反光板反光','明显遮挡','人物','保持纹理'])assert.ok(prompt.includes(word),word);
assert.ok(!prompt.includes('关闭灯'));
const off=c.buildRelightPrompt({...legacyLight,mainLight:{enabled:false},auxiliaryLights:lights},[]);assert.ok(off.includes('主光源关闭'));assert.ok(!off.includes('主光源方向：'));
const smart=c.buildRelightPrompt({...legacyLight,smart:true,auxiliaryLights:lights},[]);assert.ok(smart.includes('烛光')&&smart.includes('明确指定的光源'));
assert.match(c.buildRelightPrompt({...legacyLight,mainLight:{preset:'custom',description:'暖色壁面反射'}},[]),/光源属性说明：暖色壁面反射/);
for(const level of ['slight','strong']){const p=c.buildAnglePrompt({...legacyAngle,foregroundOcclusion:level,foregroundObject:'玻璃反光'},[]);assert.ok(p.includes('相机与主体之间')&&p.includes('玻璃反光')&&p.includes(level==='slight'?'轻微':'明显'));}
console.log(`PASS ${geometry} 项前/背/侧/顶几何断言、4 组跨半球连续性、${snapshots.length} 组旧提示词固定指纹（每组含空扩展兼容）、多光源/遮挡/关闭/智能/自定义提示词`);
