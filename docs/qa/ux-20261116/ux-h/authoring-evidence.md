# ux-h authoring evidence

Changed core: `h3FirstStep.ts`, `h3FirstStepCore.ts`, `h3SkillKit.ts`, `h3Validation.ts`, `h3Authoring.ts`, `h3AuthoringCore.ts`, `h3Bilingual.ts`, split/analyze/refine portion of `directorEngine.ts`.

- `node --experimental-strip-types scripts/test-ux-h-first-step.mjs`: exit 0. DI orchestration (one correction with concrete errors, persistent failure surfaced, cancellation, three locks, one segment failure preserves others), purpose kit, canonical timeline and renamed incompatible compiler.
- `node scripts/test-ux-h-first-step-adapter.mjs`: exit 0. Actual real adapter + existing refine/review paths with mocked chat/store boundaries: malformed structure passes to validator and receives one correction, correction still invalid is surfaced, explicit structure unlock overrides legacy locked, cancellation rejects late writes, concurrent edit preserved, locked segment makes zero requests, planning does not mutate until confirmation. Also actual manual draft/adopt records original Skill/reference trace and canonical timecode; cancel suppresses manual draft write.
- `node --experimental-strip-types scripts/qa/h3Authoring.test.ts`: exit 0, 13 existing contract cases retain legacy second-based timeline compatibility.
- `node --experimental-strip-types src/core/studio/h3Bilingual.test.ts`: exit 0, existing bilingual parsing/pairing/dialogue cases.
- `npx tsc --noEmit`: earlier complete run exit 0; root integration repeats final type check.

No real model/ComfyUI requests. Metadata validation excludes missing/deleted asset records but does not open asset files: existing generation precheck/load remains responsible for unreadable file bytes. Cancelable first-step planning, analysis, refinement and Chinese review now use h3Chat.ts to pass AbortSignal into existing chatStream; the actual adapter test verifies an abort-aware hanging transport returns cancellation in under 500ms and no late writes. Legacy callers without a signal retain chatOnce. No project package export/whole-directory script execution implemented.

Cancellation follow-up: test-director-p1-timeline exit 0 (38 cases); test-director-prompt-review exit 0 (29 cases; existing import.meta CJS warnings); test-agent-director-bridge exit 0; test-director-time-map exit 1 (74 existing missing boundary-mock exports, reported to root). No UI changes in cancellation follow-up.
