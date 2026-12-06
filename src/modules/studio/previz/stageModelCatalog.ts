import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { PrevizEntity } from '../../../core/types';
import { BODY_PRESETS } from '../../director/threed/mannequin';

type XYZ={x:number;y:number;z:number};
export type StageObject=XYZ & {id:string;yaw:number;kind?:string;model?:string;color?:string;nativeEntity?:PrevizEntity;
  pose?:string;crouch?:number;rig?:Record<string,number>;reach?:XYZ & {w:number};reachLeft?:XYZ & {w:number};w?:number;h?:number;d?:number;physicalScale?:number};
const nativeAliases:Record<string,string>={male:'adult',strong:'athletic',slim:'teen',wide:'heavy',chibi:'child'};
const heights:Record<string,number>={adult:1.75,child:1.14,teen:1.53,senior:1.60,dog:.72,cat:.36,rabbit:.40,horse:1.87,deer:1.39,bird:.26};
const oldPropSize:Record<string,number[]>={wall:[6,3,.16],platform:[2.2,.6,2.2],panel:[1,2,.08],box:[.8,.8,.8],sphere:[.9,.9,.9],cylinder:[.72,.9,.72],cone:[.84,.9,.84],torus:[.98,.26,.98],capsule:[.52,.96,.52]};
const radians=Math.PI/180;
function modelKey(o:StageObject){
  const e=o.nativeEntity;if(!e)return o.model||o.kind||'box';
  const preset=e.preset||(e.kind==='character'?'male':'box');
  return preset.startsWith('crowd')?'adult':nativeAliases[preset]||preset;
}
type Template={model:THREE.Group;clips:THREE.AnimationClip[];bounds?:{size:THREE.Vector3;center:THREE.Vector3;bottom:number}};
const vector=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const rot=(v:number)=>v*radians;
type Pose = Partial<Record<string,[number,number,number]>>;

function makeMechanicalPerformer(source: THREE.Group): Template {
  const model = new THREE.Group();
  model.add(cloneRig(source));
  const bones = new Map<string, THREE.Bone>();
  const skin: THREE.SkinnedMesh[] = [];
  model.traverse(part => {
    if (part instanceof THREE.Bone) bones.set(part.name.replace(/[._-]/g, ""), part);
    if (part instanceof THREE.SkinnedMesh) skin.push(part);
  });
  for (const mesh of skin) mesh.removeFromParent();
  model.updateMatrixWorld(true);
  // The imported humanoid's skin may still be in bind space. Size the shell from the actual joints.
  const head = bones.get("Head")?.getWorldPosition(vector());
  const foot = bones.get("FootL")?.getWorldPosition(vector());
  const scale = head && foot ? Math.abs(head.y - foot.y) / 1.53 : 1;
  const shell = new THREE.MeshStandardMaterial({ color: "#8bbfb8" });
  const joint = new THREE.MeshStandardMaterial({ color: "#4c636a" });
  joint.userData.stageTone = 0.42;
  const box = new THREE.BoxGeometry();
  const sphere = new THREE.SphereGeometry(0.5, 12, 8);
  function fit(bone: THREE.Bone | undefined, x: number, y: number, z: number, dy = 0, dz = 0, jointPart = false) {
    if (!bone) return;
    const mesh = new THREE.Mesh(jointPart ? sphere : box, jointPart ? joint : shell);
    mesh.position.copy(bone.getWorldPosition(vector())).add(vector(0, dy, dz).multiplyScalar(scale));
    mesh.scale.set(x * scale, y * scale, z * scale);
    bone.attach(mesh);
  }
  fit(bones.get("Hips"), 0.28, 0.16, 0.14, -0.015);
  fit(bones.get("Torso"), 0.21, 0.16, 0.15);
  fit(bones.get("Chest"), 0.34, 0.19, 0.20, 0.005);
  fit(bones.get("Head"), 0.17, 0.19, 0.17, 0.063);
  fit(bones.get("Head"), 0.145, 0.041, 0.056, 0.083, 0.077, true);
  for (const side of ["L", "R"]) {
    const links = [["UpperArm", "LowerArm", 0.106], ["LowerArm", "Hand", 0.086], ["UpperLeg", "LowerLeg", 0.141], ["LowerLeg", "Foot", 0.103]] as const;
    for (const [start, end, width] of links) {
      const a = bones.get(start + side), b = bones.get(end + side);
      if (!a || !b) continue;
      const p = a.getWorldPosition(vector()), q = b.getWorldPosition(vector());
      const segment = new THREE.Mesh(box, shell);
      segment.position.copy(p).lerp(q, 0.50);
      segment.scale.set(width * scale, p.distanceTo(q) * 0.76, width * scale);
      segment.quaternion.setFromUnitVectors(vector(0, 1, 0), q.sub(p).normalize());
      a.attach(segment);
      fit(a, width * 1.11, width * 1.11, width * 1.11, 0, 0, true);
    }
    fit(bones.get("Hand" + side), 0.077, 0.115, 0.063, -0.036);
    fit(bones.get("Foot" + side), 0.117, 0.09, 0.20, -0.023, 0.039);
  }
  return { model, clips: [] };
}

/** A retargeter for Quaternius humanoid meshes. Directions are expressed in world space,
 * so each bone retains the author's bind orientation and skin weights. */
class Performer {
  private joints=new Map<string,THREE.Bone>();
  private rest=new Map<THREE.Bone,THREE.Quaternion>();
  private mixer?:THREE.AnimationMixer;
  private actions=new Map<string,THREE.AnimationAction>();
  private action?:THREE.AnimationAction;
  private bindPosition:THREE.Vector3;
  constructor(private model:THREE.Object3D,clips:THREE.AnimationClip[]){
    this.bindPosition=model.position.clone();
    model.traverse(o=>{
      if(o instanceof THREE.Bone){this.joints.set(o.name.replace(/[._-]/g,'').toLowerCase(),o);this.rest.set(o,o.quaternion.clone());}
    });
    if(clips.length){this.mixer=new THREE.AnimationMixer(model);
      for(const clip of clips)this.actions.set(clip.name.split('|').pop()!.toLowerCase(),this.mixer.clipAction(clip));
    }
  }
  private bone(k:string){return this.joints.get(k.toLowerCase());}
  private pos(k:string){return this.bone(k)?.getWorldPosition(vector());}
  private aim(bone:string,child:string,world:THREE.Vector3){
    const b=this.bone(bone),p=this.pos(bone),q=this.pos(child);
    if(!b?.parent||!p||!q||world.lengthSq()<1e-8)return;
    const inv=new THREE.Matrix4().copy(b.parent.matrixWorld).invert();
    const a=q.sub(p).transformDirection(inv),dest=world.clone().transformDirection(inv);
    b.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(a,dest));b.updateWorldMatrix(false,true);
  }
  private turn(name:string,x:number,y=0,z=0){
    const b=this.bone(name);if(b&&(x||y||z))b.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rot(x),rot(y),rot(z))));
  }
  sample(o:StageObject,time:number,base:THREE.Quaternion){
    const rig=o.rig||{},pose=o.pose,custom=(o.nativeEntity?.pose??{}) as Pose;
    const walking=pose==='walk',seated=pose==='sit',phase=walking?Math.sin(time*5):0;
    const local=(x:number,y:number,z:number)=>vector(x,y,z).applyQuaternion(base);
    if(this.mixer){
      const next=(walking?this.actions.get('walk'):pose==='gesture'?this.actions.get('gesture-positive'):undefined)
        ||this.actions.get('idle')||this.actions.get('static')||this.actions.values().next().value;
      if(next&&next!==this.action){this.action?.stop();this.action=next;next.reset().play();}
      this.mixer.setTime(time);
      // Add directional head control on top of the sampled animal animation.
      const head=this.bone('Head');if(head&&(rig.headYaw||rig.headPitch)){
        const rest=this.rest.get(head);if(rest&&!next?.getClip().tracks.some(t=>t.name===head.name+'.quaternion'))head.quaternion.copy(rest);
        this.turn('Head',rig.headPitch||0,rig.headYaw||0);
      }
      return;
    }
    if(!this.bone('UpperArmL'))return;
    this.model.position.copy(this.bindPosition);
    for(const [b,q] of this.rest)b.quaternion.copy(q);
    this.model.updateWorldMatrix(true,true);
    const up=local(0,1,0);
    const sole=()=>Math.min(...['FootL','FootR'].map(n=>this.pos(n)?.dot(up)??Infinity));
    const restingFloor=sole();
    const crouch=Math.max(rig.hipBend||0,(o.crouch||0)*85);

    this.turn('Hips',custom.waist?.[0]||0,custom.waist?.[1]||0,custom.waist?.[2]||0);
    this.turn('Torso',(rig.lean||0)+(custom.chest?.[0]||0),custom.chest?.[1]||0,custom.chest?.[2]||0);
    this.turn('Neck',(rig.headPitch||0)+(custom.neck?.[0]||0),(rig.headYaw||0)+(custom.neck?.[1]||0),custom.neck?.[2]||0);
    this.model.updateWorldMatrix(true,true);
    for(const side of ['L','R']){
      const s=side==='L'?1:-1,limb=(key:string)=>custom[key+side]||[0,0,0];
      const a=limb('shoulder'),el=limb('elbow'),hip=limb('hip'),knee=limb('knee');
      const arms=(rig['arm'+side]||0)+a[0]+s*phase*23+(seated?32:pose==='gesture'&&side==='R'?42:0);
      const bend=(rig['elbow'+side]||0)+el[0]+(seated?35:pose==='gesture'&&side==='R'?62:8);
      const aw=rot(arms),bw=rot(arms+bend),spread=rot(s*(9+s*a[2]));
      // Sweep around the vertical independently at the shoulder and elbow. Zero retains the bind-plane pose.
      const steer=(x:number,y:number,z:number,degrees:number)=>{
        const angle=rot(s*degrees),c=Math.cos(angle),sn=Math.sin(angle);
        return local(x*c+z*sn,y,z*c-x*sn);
      };
      this.aim('UpperArm'+side,'LowerArm'+side,steer(Math.sin(spread),-Math.cos(aw)*Math.cos(spread),Math.sin(aw),rig['armSweep'+side]||0));
      this.aim('LowerArm'+side,'Hand'+side,steer(Math.sin(spread)*.4,-Math.cos(bw),Math.sin(bw),rig['foreSweep'+side]||0));
      // Keep the sole level when a low seat sends the knees and ankles forward.
      const foot=seated||crouch>0&&!walking?this.bone('Foot'+side):undefined;
      const soleOrientation=foot?.getWorldQuaternion(new THREE.Quaternion());
      const thigh=rot(hip[0]+(seated?82:0)+crouch-s*phase*26);
      const shin=thigh-rot(knee[0]+(rig['knee'+side]||0)+(seated?85:0)+(walking?Math.max(0,s*phase)*37:0));
      this.aim('UpperLeg'+side,'LowerLeg'+side,local(s*.05,-Math.cos(thigh),Math.sin(thigh)));
      this.aim('LowerLeg'+side,'Foot'+side,local(0,-Math.cos(shin),Math.sin(shin)));
      if(foot?.parent&&soleOrientation){
        foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(soleOrientation));
        foot.updateWorldMatrix(false,true);
      }
    }
    // Plant the lower foot at its standing height before solving either hand in world space.
    const groundCorrection=restingFloor-sole(),parent=this.model.parent;
    if(parent&&Number.isFinite(groundCorrection)&&Math.abs(groundCorrection)>1e-6){
      const world=this.model.getWorldPosition(vector()).addScaledVector(up,groundCorrection);
      this.model.position.copy(parent.worldToLocal(world));this.model.updateWorldMatrix(true,true);
    }
    for(const [side,reach] of [['R',o.reach],['L',o.reachLeft]] as const){
      if(!reach?.w)continue;
      const at=this.pos('UpperArm'+side),joint=this.pos('LowerArm'+side),hand=this.pos('Hand'+side);
      if(!at||!joint||!hand)continue;
      const target=hand.clone().lerp(vector(reach.x,reach.y,-reach.z),THREE.MathUtils.clamp(reach.w,0,1));
      const upper=at.distanceTo(joint),lower=joint.distanceTo(hand),delta=target.sub(at);
      if(upper<=1e-4||lower<=1e-4||delta.lengthSq()<1e-8)continue;
      const distance=THREE.MathUtils.clamp(delta.length(),Math.abs(upper-lower)+1e-4,upper+lower-1e-4);
      const axis=delta.normalize(),elbow=local(side==='R'?-.45:.45,-1,-.15);
      elbow.addScaledVector(axis,-elbow.dot(axis)).normalize();
      const along=(upper*upper-lower*lower+distance*distance)/(2*distance);
      const mid=axis.clone().multiplyScalar(along).addScaledVector(elbow,Math.sqrt(Math.max(0,upper*upper-along*along)));
      this.aim('UpperArm'+side,'LowerArm'+side,mid);
      this.aim('LowerArm'+side,'Hand'+side,axis.multiplyScalar(distance).sub(mid));
    }
  }
  pins(id:string){return Object.entries({lean:'Hips',headPitch:'Neck',headYaw:'Head',armL:'UpperArmL',armR:'UpperArmR',elbowL:'LowerArmL',elbowR:'LowerArmR',handL:'HandL',handR:'HandR',hipL:'UpperLegL',hipR:'UpperLegR',kneeL:'LowerLegL',kneeR:'LowerLegR',ankleL:'FootL',ankleR:'FootR'}).flatMap(([key,name])=>{
    const p=this.pos(name);return p?[{id,key,x:p.x,y:p.y,z:-p.z}]:[];
  });}
  dispose(){this.mixer?.stopAllAction();this.mixer?.uncacheRoot(this.model);}
}

export class StageModelCatalog {
  private assets=new Map<string,Template>();
  private disposed=false;
  private pending?:Promise<void>;
  ready(){return this.assets.size>0;}
  load(){
    return this.pending??=this.loadModels().catch(err=>{this.pending=undefined;throw err;});
  }
  private async loadModels(){
    const dir=new URL(import.meta.env.BASE_URL+'director-previs/assets/catalog/',location.href);
    const res=await fetch(new URL('models.json',dir));if(!res.ok)throw Error('白模目录无法读取。');
    const list=await res.json() as string[],loader=new GLTFLoader();
    let index=0;
    await Promise.all(Array.from({length:6},async()=>{
      while(index<list.length&&!this.disposed){
        const name=list[index++];if(this.assets.has(name))continue;
        const gltf=await loader.loadAsync(new URL(name+'.glb',dir).href).catch(()=>{throw Error('无法读取本地白模 '+name);});
        if(this.disposed){this.release(gltf.scene);return;}
        if(gltf.scene.userData.momoModelCollection){
          for(const item of [...gltf.scene.children]){
            const wrapper=new THREE.Group();wrapper.add(item);
            this.assets.set(item.name,{model:wrapper,clips:[]});
          }
        }else this.assets.set(name,{model:gltf.scene,clips:gltf.animations});
      }
    }));
    const adult = this.assets.get("adult");
    if (adult && !this.disposed) this.assets.set("mechanical", makeMechanicalPerformer(adult.model));
  }
  private bounds(name:string,t:Template){
    if(t.bounds)return t.bounds;
    const box=new THREE.Box3().setFromObject(t.model,true),size=box.getSize(vector());
    if(box.isEmpty()||![size.x,size.y,size.z].every(Number.isFinite))throw Error('白模尺寸无效 '+name);
    t.model.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;}});
    return t.bounds={center:box.getCenter(vector()),size,bottom:box.min.y};
  }
  private release(root:THREE.Object3D){
    const geo=new Set<THREE.BufferGeometry>(),mats=new Set<THREE.Material>();
    root.traverse(o=>{if(o instanceof THREE.Mesh){geo.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])mats.add(m);}});
    for(const g of geo)g.dispose();for(const m of mats)m.dispose();
  }
  dispose(){this.disposed=true;for(const x of this.assets.values())this.release(x.model);this.assets.clear();}
  key(o:StageObject){return o.nativeEntity?.preset?.startsWith('crowd')?o.nativeEntity.preset:modelKey(o);}
  make(o:StageObject){
    const key=modelKey(o),t=this.assets.get(key);if(!t)throw Error('白模目录缺少 '+key);
    const bounds=this.bounds(key,t);
    const root=new THREE.Group(),content=new THREE.Group();root.add(content);
    const e=o.nativeEntity,preset=e?.preset||'',isActor=!!o.model||e?.kind==='character';
    const [rows,cols]=preset.startsWith('crowd')?(preset==='crowd22'?[2,2]:preset==='crowdLine'?[1,5]:[3,3]):[1,1];
    const people:Performer[]=[];
    for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
      const model=cloneRig(t.model),normalized=new THREE.Group();normalized.add(model);
      normalized.position.set(-bounds.center.x,-bounds.bottom,-bounds.center.z);
      const slot=new THREE.Group();slot.add(normalized);content.add(slot);
      slot.position.set((j-(cols-1)/2)*bounds.size.y*.48,0,(i-(rows-1)/2)*bounds.size.y*.48);
      if(isActor)people.push(new Performer(model,t.clips));
    }
    const baseQ=new THREE.Quaternion(),lastMatrix=new THREE.Matrix4();
    let lastPose:string|undefined;
    let lastWidth:number|undefined,lastHeight:number|undefined,lastDepth:number|undefined;
    return {root,pose:(object:StageObject,time:number)=>{
      if(isActor){
        const natural=e?(BODY_PRESETS[preset]?.spec.height??1.75):(heights[key]??1.75)*(object.physicalScale??1);
        // Walking, animated clips and world-space hand targets all affect the rendered skeleton.
        const pose=JSON.stringify([natural,object.pose,object.crouch,object.rig,object.reach,object.reachLeft,object.nativeEntity?.pose,
          t.clips.length||object.pose==='walk'?time:0]);
        if(lastPose===pose&&lastMatrix.equals(root.matrix))return false;
        lastPose=pose;
        content.scale.setScalar(natural/Math.max(.001,bounds.size.y));
        content.rotation.y=e?0:Math.PI;

      }else{
        const old=e?oldPropSize[preset]:null,w=old?.[0]??object.w??1,h=old?.[1]??object.h??1,d=old?.[2]??object.d??1;
        if(w===lastWidth&&h===lastHeight&&d===lastDepth&&lastMatrix.equals(root.matrix))return false;
        lastWidth=w;lastHeight=h;lastDepth=d;
        // Preserve the long side of furniture even when exporters chose a different front axis.
        const swap=w>d*1.2?bounds.size.z>bounds.size.x*1.2:d>w*1.2&&bounds.size.x>bounds.size.z*1.2;
        content.rotation.y=swap?Math.PI/2:0;
        content.position.y=!e&&key==='platform'?-h:0;
        content.scale.set((swap?d:w)/Math.max(.001,bounds.size.x),h/Math.max(.001,bounds.size.y),(swap?w:d)/Math.max(.001,bounds.size.z));
      }
      lastMatrix.copy(root.matrix);
      root.updateMatrixWorld(true);content.getWorldQuaternion(baseQ);
      for(const p of people)p.sample(object,time,baseQ);
      if(people.length)root.updateMatrixWorld(true);
      return true;
    },pins:(id:string)=>people.flatMap(p=>p.pins(id)),stop:()=>{for(const p of people)p.dispose();}};
  }
}
