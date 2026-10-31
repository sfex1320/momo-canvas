/** 修复只贴回明确授权的蒙版；Alpha也按同一权重合成。 */
export function applyRepairMask(original:Uint8ClampedArray,repaired:Uint8ClampedArray,mask:Uint8Array):Uint8ClampedArray{
 if(original.length!==repaired.length||original.length!==mask.length*4)throw Error('修复图与蒙版尺寸不一致');
 const out=new Uint8ClampedArray(original);
 for(let p=0;p<mask.length;p++){if(!mask[p])continue;const a=mask[p]/255;for(let c=0;c<4;c++)out[p*4+c]=original[p*4+c]*(1-a)+repaired[p*4+c]*a;}
 return out;
}
export function protectRepairMask(mask:Uint8Array,protection:Uint8Array):Uint8Array{
 if(mask.length!==protection.length)throw Error('保护区域与蒙版尺寸不一致');
 return mask.map((v,i)=>protection[i]>0?0:v);
}
export function validateRepairMask(mask:Uint8Array){
 const covered=mask.reduce((n,v)=>n+(v>0?1:0),0);
 if(!covered)throw Error('修复蒙版为空，请先用笔刷标记残字');
 if(covered/mask.length>.9)throw Error('禁止整幅自动修复，请只标记需要去字的局部区域');
}
