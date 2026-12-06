import { useId, useState } from "react";
import type { DirectorProject } from "../../../core/types";
import { patchStudioUi } from "../../../core/studio/studioStore";
import { IcChevronD } from "../../../ui/icons";

/** A production view of the live scene list. Editing and rehearsal use the same segment IDs. */
export function ProjectShotBook({ project, onScripts }: { project: DirectorProject; onScripts?: () => void }) {
  const uid = useId();
  const [collapsedId, setCollapsedId] = useState<string>();
  const segments = project.scenes.flatMap(scene => scene.segments);
  const currentId = segments.find(s => s.id === project.studioUi?.segId)?.id ?? segments[0]?.id;
  const totalSec = Number(segments.reduce((sum, segment) => sum + segment.durationSec, 0).toFixed(2));
  return <section className="sc-book" aria-label="项目分镜台本">
    <header className="sc-book-head"><h2>项目分镜</h2><span>{segments.length} 段 · {totalSec} 秒</span></header>
    {project.scenes.map((scene, sceneIndex) => <section key={scene.id} className="sc-book-scene">
      <h3>{scene.location || "未命名场景"}</h3>
      {scene.segments.map((segment, index) => {
        const titleId = `${uid}-s${sceneIndex}-g${index}`;
        const current = currentId === segment.id && collapsedId !== segment.id;
        const shots = segment.shots ?? [];
        const dialogue = (segment.dialogue ?? []).filter(Boolean);
        return <article key={segment.id} className="sc-book-seg" aria-labelledby={titleId}>
          <h4><button type="button" className="sc-book-line" aria-expanded={current} aria-controls={titleId + '-body'}
            onClick={() => {
              setCollapsedId(current ? segment.id : undefined);
              if (currentId !== segment.id) patchStudioUi(project.id, { segId: segment.id });
            }}>
            <IcChevronD size={13} className="sc-book-arrow" aria-hidden="true" />
            <span id={titleId}>{segment.summary || `片段 ${index + 1}`}</span>
            <small>{segment.durationSec} 秒</small>
          </button></h4>
          <div className="sc-book-details" id={titleId + '-body'} hidden={!current}>
            {current && <>
              {shots.length > 0 && <ol className="sc-book-shots">{shots.map(shot => {
                const framing = [shot.shotSize, shot.camera].filter(Boolean).join(" · ");
                const empty = !framing && !shot.action && !shot.audio;
                return <li key={shot.id}>
                  <time>{shot.startSec}–{shot.endSec}s</time>
                  <div className="sc-book-shot">
                    {framing && <span className="sc-book-framing">{framing}</span>}
                    {shot.action && <span className="sc-book-action">{shot.action}</span>}
                    {shot.audio && <span className="sc-book-audio">{shot.audio}</span>}
                    {empty && <span className="sc-book-todo">待编写</span>}
                  </div>
                </li>;
              })}</ol>}
              {dialogue.length > 0 && <ul className="sc-book-dialogue">{dialogue.map((line, i) => <li key={i}>{line}</li>)}</ul>}
              <div className="sc-book-actions">
                <button type="button" className="st-btn sm" aria-describedby={titleId} onClick={() => patchStudioUi(project.id, { station: "director", segId: segment.id })}>编写本段</button>
                <button type="button" className="st-btn sm" aria-describedby={titleId} onClick={() => patchStudioUi(project.id, { station: "previz", segId: segment.id })}>排演本段</button>
                <button type="button" className="st-btn sm" aria-describedby={titleId} onClick={() => patchStudioUi(project.id, { station: "h3", segId: segment.id })}>生成选片</button>
              </div>
            </>}
          </div>
        </article>;
      })}
    </section>)}
    {!segments.length && <div className="st-empty"><b>还没有项目分镜</b><div className="sc-start-actions">{onScripts && <button type="button" className="st-btn primary" onClick={onScripts}>返回剧本</button>}
      <button type="button" className="st-btn" onClick={() => patchStudioUi(project.id, { station: "director" })}>去编写</button></div>
    </div>}
  </section>;
}
