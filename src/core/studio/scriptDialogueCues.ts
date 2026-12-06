import type { DirectorSegment, PostSubtitleStyle } from "../types";
import { extractDialogue } from "./h3BilingualCore";

export type ScriptDialogueCue = { sourceKey: string; startSec: number; endSec: number; text: string };
export function normalizeSubtitleStyle(style?: Partial<PostSubtitleStyle>): PostSubtitleStyle {
  const requested=style?.fontPercent;
  return {fontPercent:typeof requested==="number" && Number.isFinite(requested) ? Math.min(8,Math.max(2,requested)) : 4,
    position:style?.position==="top" ? "top" : "bottom"};
}

/** libass 的部分桌面构建不支持中文自动折行，因此预览与烧录共用显式换行。 */
export function wrapSubtitleText(text:string, width:number, height:number, fontPercent:number):string {
  if (!(width>0 && height>0 && fontPercent>0)) return text;
  const capacity=Math.max(1, Math.floor(width*.78/(Math.min(width,height)*fontPercent/100)));
  return text.split("\n").map(paragraph=>{
    const lines:string[]=[];
    let line="",units=0;
    const size=(c:string)=>/^[\x20-\x7e]$/.test(c)?(/[MW@#]/.test(c)?1:.72):1;
    for (const word of paragraph.match(/[a-zA-Z0-9'’-]+|\s+|./gu)??[]) {
      const weight=Array.from(word).reduce((n,c)=>n+size(c),0);
      if (units>0 && units+weight>capacity && weight<=capacity) {
        lines.push(line.trimEnd()); line=""; units=0;
      }
      for(const c of word){
        if(!units && /\s/.test(c))continue;
        if(units+size(c)>capacity && units){lines.push(line.trimEnd());line="";units=0;}
        line+=c;units+=size(c);
      }
    }
    if(line||!lines.length)lines.push(line.trimEnd());
    return lines.join("\n");
  }).join("\n");
}

const cleanLine=(line:string)=>line.trim().replace(/^([\p{L}·][\p{L}\d· ]{0,11})(?:[（(][^）)]{1,16}[)）])?\s*[：:]\s*/u,"").replace(/^“([^”]*)”$/u,"$1").trim();
const comparable=(line:string)=>cleanLine(line).replace(/[\s\p{P}]/gu,"").toLocaleLowerCase();

function spokenLines(segment:DirectorSegment){
  const fromScript=()=> {
    const text=segment.scriptText??"", tagged=extractDialogue(text);
    if(tagged.length)return tagged;
    return text.split(/\r?\n/).map(s=>s.trim()).filter(s=>
      /^[\p{L}·][\p{L}\d· ]{0,11}(?:[（(][^）)]{1,16}[)）])?\s*[：:]\s*\S/u.test(s)
      && !/^(场景|镜头|动作|地点|景别|时长|画面|声音|音效|音乐|机位|运镜|时间|转场|场次|人物|角色|环境)[：:]/u.test(s));
  };
  const lines=[segment.dialogue,segment.h3Prompt?.en?.dialogue,segment.h3Prompt?.zh?.dialogue].find(list=>list?.some(s=>s.trim()))??fromScript();
  return lines.map(cleanLine).filter(Boolean);
}

/** 使用镜头内命中的原话定位。缺少镜头标记时在相邻已知镜头之间按文字长度估时。 */
export function scriptDialogueCues(segment:DirectorSegment):ScriptDialogueCue[]{
  const lines=spokenLines(segment),duration=segment.durationSec;
  if(!lines.length||!Number.isFinite(duration)||duration<=0)return [];
  const shots=(segment.shots??[]).filter(s=>Number.isFinite(s.startSec)&&Number.isFinite(s.endSec)&&s.startSec>=0&&s.startSec<s.endSec&&s.startSec<duration)
    .slice().sort((a,b)=>a.startSec-b.startSec);
  let scan=0,offset=0;
  const anchors=lines.map(line=>{
    const needle=comparable(line);if(!needle)return null;
    for(let i=scan;i<shots.length;i++){
      const hay=comparable(shots[i].audio??"");
      const pos=hay.indexOf(needle,i===scan?offset:0);
      if(pos>=0){scan=i;offset=pos+needle.length;return shots[i];}
    }
    return null;
  });
  const cues:ScriptDialogueCue[]=[];
  for(let begin=0;begin<lines.length;){
    const anchor=anchors[begin];let end=begin+1;
    while(end<lines.length&&anchors[end]===anchor)end++;
    let start=anchor?.startSec??(begin?anchors[begin-1]?.endSec:0)??0;
    let limit=Math.min(duration,anchor?.endSec??anchors[end]?.startSec??duration);
    // 连续的标记镜头之间没有空档时，将原文中的未定位对白和邻近镜头同组分配。
    if(limit<=start){
      const next=anchors[end],last=cues[cues.length-1];
      if(next){start=next.startSec;limit=Math.min(duration,next.endSec);while(end<lines.length&&anchors[end]===next)end++;}
      else if(last){cues.pop();begin--;start=last.startSec;limit=last.endSec;}
    }
    let remaining=lines.slice(begin,end).reduce((sum,s)=>sum+Math.max(1,Array.from(s).length),0);
    for(let i=begin;i<end;i++){
      const weight=Math.max(1,Array.from(lines[i]).length);
      const to=i===end-1?limit:start+(limit-start)*weight/remaining;
      if(to>start)cues.push({sourceKey:segment.id+":line:"+i,startSec:start,endSec:to,text:lines[i]});
      start=to;remaining-=weight;
    }
    begin=end;
  }
  return cues;
}
