# stk2-a1 sticker core implementation

- Allowed edits: stickerPresets.ts, imageCaption.ts, stickerCaption.ts, derivedCapabilities/creativePreset.ts, multiStepPreset.ts, types.ts (two sticker fields), test-agent-sticker-preset.mjs, test-image-caption.mjs.
- buildStickerPrompt(n, scene, expressions, background, keyColor?, subject?) uses concise Chinese hard constraints and per-cell short phrases. Sticker scene has maximum 30 characters, subject maximum 40. Non-sticker scene/prompt paths are unchanged. Test keeps original non-sticker SHA snapshot.
- StickerCaptionOptions.captionStyle?: 'default'|'cartoon'; ImageGenData.stickerCaptionStyle and stickerSubject preserve options. CaptionSpec.captionStyle defaults default; cartoon stroke default .22 vs .14, existing color controls override face color.
- resolveCaptionFont(font, measure, captionStyle?) tries measured cartoon families in order then standard candidates. CaptionResult.fontFallback and StickerCaptionInfo.fontFallback state default fallback; real family is fontUsed.
- listCaptionFonts(signal?,measure?) returns Promise<CaptionFontOption[]> ({value,label,available}), dynamically reuses posterFonts and existing glyph coverage helper, batches inventory every 32 entries, falls back to measured candidates in browser/unavailable native environment. Does not use document.fonts.check.
- All new schemas have explicit types and no lookaround/backreference. Font field accepts bounded safe family names to represent native inventory; rendering still proves availability and falls back.

## Assertion changes and reasons

- Default normalized caption gains captionStyle:default; exact-field assertion updated, all old defaults identical.
- Fixed-font enum rejection replaced with unsafe-family rejection and real measurement/fallback assertions because native inventory has more families than static list. The invalid name is now a valid request that deterministically falls back; uninstalled fonts cannot falsely become fontUsed.
- Prompt English keyword assertions replaced by exact semantic labels and Chinese hard-rule assertions, plus <=1200-character checks for 9/16 and worst-case 16×40 custom labels. No hard behavior threshold reduced.
- New font/style cases assert fixed cartoon priority, missing-font next choice/default fallback, thicker outline default, explicit color, real fontUsed and truthful fallback.
- Browser caption replay includes default and cartoon styles; forged saved style must fail, along existing exact-render, outside-pixel, forged-box and forged-font rejection.

## Verification pending central coordinator

No tests/builds/drivers run by child per resource coordination. Suggested serial runs: test-image-caption.mjs; test-agent-sticker-preset.mjs (MOMO_QA_PORT 3020–3039); test-agent-schema-regex-support.mjs; test-run-task-coverage.mjs; tsc/build. Register listCaptionFonts as new async entry. Parent owns final local/manual chain and UI tests.

## Capability metadata test follow-up

- Modified only scripts/test-capability-meta.mjs; baseline fixture remains byte identical. Added real assistantPreset/precondition/AI preset/sticker/caption and sniff/sanitize pure modules to metadata bundle whitelist; store/native/model/dynamic execution boundaries still deny calls.
- Preserves original baseline's exact ID arrays and original assistant descriptor SHA by filtering only canvas.run_preset for the old snapshot. Separately asserts exactly one new ID in all/assistant catalogs and exact new descriptor/schema/risk/meta, function identity with real definition, safe regex schema, pure validator acceptance/rejection. Goal catalog must remain exactly the old baseline, including after temporary probes are removed.
- No tests or prechecks run by child. Root should run test-capability-meta.mjs serially.
