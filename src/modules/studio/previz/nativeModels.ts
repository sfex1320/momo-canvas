import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { entityPos, entityRotY, POSE_PRESETS } from '../../director/threed/mannequin';
import { SkeletalRig } from '../../director/threed/skeletalRig';
import { assetUrl } from '../../../core/services/assetFiles';
import { motionFrame } from '../../../core/previzMotion';
import type { PrevizEntity } from '../../../core/types';

import { StageModelCatalog, type StageObject } from './stageModelCatalog';

type NativeObject = StageObject & {nativeEntity:PrevizEntity};
type Point = {x:number;y:number;z:number;dx:number;dy:number;dz:number};
type Part = {size?:number[]; root:THREE.Group; rig?:SkeletalRig; key:string; catalog?:ReturnType<StageModelCatalog['make']>; clay:ReturnType<typeof applyStageClay>};
const rad = Math.PI/180;
function disposeObject(group:THREE.Object3D, materials=true) {
  group.traverse(object=>{
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points)) return;
    object.geometry.dispose();
    if(materials)for(const m of Array.isArray(object.material)?object.material:[object.material]){
      for(const value of Object.values(m))if(value instanceof THREE.Texture)value.dispose();
      m.dispose();
    }
  });
}

/** Display-only materials. Keep imported alpha cutouts (lettering, leaves, perforations),
 * face sidedness and mesh normals, without altering the asset or its shared textures. */
function applyStageClay(root:THREE.Object3D) {
  type StageMaterial = THREE.PointsMaterial | THREE.LineBasicMaterial | THREE.MeshStandardMaterial;
  const cache=new Map<THREE.Material,StageMaterial>();
  const restore:Array<()=>void>=[];
  let tint = "#e9e9e9";
  function replacement(original:THREE.Material) {
    const found=cache.get(original);
    if(found)return found;
    const source=original as THREE.MeshStandardMaterial;
    const common={
      color:0xe9e9e9,side:source.side,transparent:source.transparent,opacity:source.opacity,
      alphaTest:source.alphaTest,depthWrite:source.depthWrite,depthTest:source.depthTest,
      visible:source.visible,vertexColors:source.vertexColors
    };
    let material:StageMaterial;
    if(original instanceof THREE.PointsMaterial)material=new THREE.PointsMaterial({...common,size:original.size,sizeAttenuation:original.sizeAttenuation,map:original.map,alphaMap:original.alphaMap});
    else if(original instanceof THREE.LineBasicMaterial)material=new THREE.LineBasicMaterial({...common,linewidth:original.linewidth});
    else material=new THREE.MeshStandardMaterial({...common,roughness:.88,metalness:0,map:source.map??null,alphaMap:source.alphaMap??null,normalMap:source.normalMap??null,bumpMap:source.bumpMap??null,bumpScale:source.bumpScale??1});
    if(source.normalScale && material instanceof THREE.MeshStandardMaterial)material.normalScale.copy(source.normalScale);
    if (typeof original.userData.stageTone === "number") material.color.multiplyScalar(original.userData.stageTone);
    // Three uses both texture alpha and vertex alpha for glTF. Restore only RGB after their chunks.
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n diffuseColor.rgb = diffuse;');
    };
    cache.set(original,material);
    return material;
  }
  root.traverse(node=>{
    // The editor draws its own direction/gizmo overlays. Keep the helper out of film frames and picking.
    if(node.userData.groundArrow){node.visible=false;node.traverse(child=>child.layers.disableAll());return;}
    if(!(node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.Points))return;
    const source=node.material;
    node.material=Array.isArray(source)?source.map(replacement):replacement(source);
    restore.push(()=>{node.material=source;});
  });
  return {
    tint(color?: string) {
      const next = /^#[a-f\d]{6}$/i.test(color ?? "") ? color! : "#e9e9e9";
      if (tint === next) return;
      tint = next;
      for (const [original, material] of cache) material.color.set(next).multiplyScalar(original.userData.stageTone ?? 1);
    },
    release() { for(const reset of restore)reset();for(const m of cache.values())m.dispose(); },
  };
}

/** Original MOMO meshes and skeletons live in the same scene/depth buffer as the staging library. */
export class NativeStageModels {
  constructor(private readonly showObjectColors = false) {}
  readonly three=THREE;
  private catalog=new StageModelCatalog();
  private views=new Set<Map<string,Part>>();
  loadCatalog(){return this.catalog.load();}
  catalogReady(){return this.catalog.ready();}
  minimumY(object:StageObject,time:number,transform:(object:StageObject)=>THREE.Matrix4|null){
    const probe=new THREE.Scene(),view=this.bind(probe);
    try{
      view.sync([object],time,transform);
      return new THREE.Box3().setFromObject(probe,true).min.y;
    }finally{view.dispose();}
  }
  dimensions(id:string){
    for(const view of this.views){
      const part=view.get(id);if(!part)continue;
      if(part.size)return part.size;
      const s=new THREE.Box3().setFromObject(part.root,true).getSize(new THREE.Vector3());
      if([s.x,s.y,s.z].every(Number.isFinite))return part.size=[s.x,s.z,s.y];
    }
  }
  readonly poses=POSE_PRESETS;
  rigInfo(e:PrevizEntity){
    const root=e.modelAssetPath&&this.templates.get(e.modelAssetPath);if(!root)return;
    const bones:{key:string;name:string}[]=[];
    root.traverse(o=>{if(o instanceof THREE.Bone)bones.push({key:String(bones.length),name:o.name||'骨骼 '+(bones.length+1)});});
    return {bones,clips:root.animations.map(c=>c.name)};
  }
  frame(e:PrevizEntity,time:number){return motionFrame({...e,pos:entityPos(e)},time);}
  async importFile(file:File){
    const {useAssets}=await import('../../../core/stores/assetStore');
    const item=await useAssets.getState().importFileGetItem(file);
    if(!item)throw Error('模型无法收录到资产库');
    const {blobDataUrl}=await import('../../../core/imagePixels');
    const modelAssetPath=item.path.startsWith('blob:')?await blobDataUrl(file):item.path;
    const entity:PrevizEntity={id:crypto.randomUUID(),kind:'prop',name:file.name.replace(/\.(gltf|glb)$/i,''),x:50,y:50,angle:180,color:'#bfccd0',pos:[0,0,0],rotDeg:[0,0,0],scale3:[1,1,1],preset:'glb',modelAssetPath};
    await this.load(entity);return entity;
  }
  sample(o:NativeObject,time:number){
    const e=o.nativeEntity,initial=entityPos(e),frame=motionFrame({...e,pos:initial},time);
    return {...o,x:o.x+frame.pos[0]-initial[0],y:o.y+frame.pos[1]-initial[1],z:o.z-frame.pos[2]+initial[2],yaw:o.yaw-frame.rotDeg[1]+entityRotY(e)};
  }
  private templates=new Map<string,THREE.Group>();
  private loader=new GLTFLoader(new THREE.LoadingManager().setURLModifier(input=>{
    const url=new URL(input,location.href);
    if(['blob:','data:','asset:'].includes(url.protocol)||url.origin===location.origin||url.hostname==='asset.localhost')return url.href;
    throw Error('请将三维模型的纹理与缓冲区嵌入本地 GLB 文件');
  }));
  private disposed=false;
  async load(entity:PrevizEntity) {
    const path=entity.modelAssetPath;
    if(!path||this.templates.has(path))return;
    const gltf=await this.loader.loadAsync(/^(data:|blob:)/.test(path)?path:assetUrl(path)).catch(err=>{
      throw Error('无法载入本地模型「'+entity.name+'」：'+(err instanceof Error?err.message:'文件不可读或资源缺失'));
    });
    if(this.disposed){disposeObject(gltf.scene);return;}
    const model=gltf.scene,wrapper=new THREE.Group();wrapper.add(model);
    const box=new THREE.Box3().setFromObject(model),height=box.max.y-box.min.y;
    if(!Number.isFinite(height)||height<=0){disposeObject(model);throw Error('模型「'+entity.name+'」的尺寸无效');}
    wrapper.scale.setScalar(1.7/height);box.setFromObject(wrapper);
    const center=box.getCenter(new THREE.Vector3());wrapper.position.set(-center.x,-box.min.y,-center.z);
    wrapper.animations=gltf.animations;
    wrapper.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;}});
    this.templates.set(path,wrapper);
  }
  dispose(){this.disposed=true;this.catalog.dispose();for(const root of this.templates.values())disposeObject(root);this.templates.clear();}
  private make(o:StageObject):Part {
    const e=o.nativeEntity;
    if(e?.modelAssetPath){
      const cached=this.templates.get(e.modelAssetPath);
      if(!cached)throw Error('本地模型未加载：'+e.name);
      const content=cloneRig(cached),root=new THREE.Group();root.add(content);
      const rig=new SkeletalRig(content,cached.animations);
      return {root,rig,key:e.modelAssetPath,clay:applyStageClay(root)};
    }
    const catalog=this.catalog.make(o),root=catalog.root;
    return {root,catalog,key:this.catalog.key(o),clay:applyStageClay(root)};
  }
  bind(scene:THREE.Scene){
    const parts=new Map<string,Part>(), raycast=new THREE.Raycaster();
    this.views.add(parts);
    const release=(part:Part)=>{scene.remove(part.root);part.rig?.dispose();part.clay.release();part.catalog?.stop();};
    return {
      labels:(color:(id:string)=>string)=>{
        const restored:Array<[THREE.Mesh,THREE.Material|THREE.Material[]]>=[];
        const materials:THREE.Material[]=[];
        for(const [id,part] of parts){
          const flat=new THREE.MeshBasicMaterial({color:color(id),toneMapped:false,fog:false,side:THREE.DoubleSide});materials.push(flat);
          part.root.traverse(o=>{if(o instanceof THREE.Mesh){restored.push([o,o.material]);o.material=flat;}});
        }
        return ()=>{for(const [mesh,material] of restored)mesh.material=material;materials.forEach(m=>m.dispose());};
      },
      pins:(id:string)=>parts.get(id)?.catalog?.pins(id)??[],
      sync:(objects:StageObject[],time:number,stageTransform?:(object:StageObject)=>THREE.Matrix4|null)=>{
        let geometryChanged=false;
        const ids=new Set(objects.map(o=>o.id));
        for(const [id,part] of parts)if(!ids.has(id)){release(part);parts.delete(id);geometryChanged=true;}
        for(const o of objects){
          const e=o.nativeEntity,key=e?.modelAssetPath||this.catalog.key(o);
          let part=parts.get(o.id);
          if(part?.key!==key){
            if(part)release(part);
            geometryChanged=true;
            part=this.make(o);part.root.userData.stageId=o.id;scene.add(part.root);parts.set(o.id,part);
          }
          const frame=e?motionFrame({...e,pos:entityPos(e)},time):undefined;
          if (this.showObjectColors) part.clay.tint(o.color ?? e?.color);
          part.root.position.set(o.x,o.y,-o.z);
          part.root.rotation.set((frame?.rotDeg[0]??0)*rad,-o.yaw*rad,(frame?.rotDeg[2]??0)*rad);
          if(frame)part.root.scale.set(...frame.scale3);else part.root.scale.setScalar(1);
          if(e)part.rig?.sample({...e,animationTime:time});
          part.root.updateMatrix();
          const transform=stageTransform?.(o);
          if(transform)part.root.matrix.premultiply(transform);
          part.root.matrixAutoUpdate=!transform;
          if(part.catalog){
            if(part.catalog.pose(o,time)){part.size=undefined;geometryChanged=true;}
          }else{
            // Imported skeleton clips can move vertices without changing the root matrix.
            part.root.updateMatrixWorld(true);
            part.size=undefined;geometryChanged=true;
          }
        }
        return geometryChanged;
      },
      hit:(r:Point,ignored?:Set<string>)=>{
        raycast.set(new THREE.Vector3(r.x,r.y,-r.z),new THREE.Vector3(r.dx,r.dy,-r.dz));
        const roots=[...parts.entries()].filter(([id])=>!ignored?.has(id)).map(([,p])=>p.root);
        const hit=raycast.intersectObjects(roots,true)[0];if(!hit)return;
        let o:THREE.Object3D|null=hit.object;while(o&&!o.userData.stageId)o=o.parent;
        if(o)return {id:String(o.userData.stageId),point:{x:hit.point.x,y:hit.point.y,z:-hit.point.z}};
      },
      dispose:()=>{this.views.delete(parts);for(const part of parts.values())release(part);parts.clear();}
    };
  }
}
