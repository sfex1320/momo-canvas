# stk2-a1 assistant rules scope

Implemented files:
- src/core/agentEngine.ts: short common prompt; workflow/design/media/recovery/parameter rules conditionally injected; direct-preset terminal handling; fixed caller attachment snapshot at turn start; no history generation refs; guided missing-attachment edit.
- src/core/agentTurn.ts: current attachments only, optional same-turn generated images retained for video chain; referenceMode ignored as historical field.
- src/core/capability/index.ts: optional allowIds for tool catalog; subscription billing forwarded into budgetGate; correct channel confirmation wording.
- src/core/agentWorkflowGoal.ts: pure cleanAgentWorkflowSupplement(original, supplemental), conservative missing source observations only; internal process tokens discard whole paragraph.
- scripts/test-agent-routing.mjs: updated history-edit assertion to zero generation + explicit guide, then explicit attachment edit; added terminal preset done/blocked/error/cancel and frozen turn snapshot; short-vs-existing task prompt conditions.
- scripts/qa/audit.ts: browser old-ref tests replaced with equally strong no-history/new-attachment pixel content checks; same-turn image->video ref and readonly referenceMode assertions.
- scripts/test-agent-workflow-goal.mjs: narrow pure goal sanitization checks.

No test, build, precheck, browser, external service or native application was run by this child. Root owns serial verification.

Required integration by root:
1. conversation.ts import cleanAgentWorkflowSupplement from ../agentWorkflowGoal; use it instead of action.goal.trim before existing marker assembly.
2. conversation.ts attachment list ignores referenceMode (historical field), retain actual message/current user image list.
3. CallerCtx assistantTurn type, subscription estimate billing and run_preset actual implementation owned by root.

Changed assertion reasons:
- test-agent-routing original no-attachment edit used old rendered image automatically. Replaced with zero image request, zero node creation, visible reattach/edit-card guide; then current attachment only (exact refImages and retry snapshot) performs one edit.
- audit corresponding original edit changed to no-generation guide, then explicit new upload FormData exact byte check; old cross-turn fallback now requires empty refs while still accepting current attachments and within-turn generated image.
- audit one-shot referenceMode UI assertions removed: field is readonly historical data now; replaced by current-input reference rule and direct historical-field-ignore assertion. UI block belongs to B, untouched.
- no test thresholds or quality assertions lowered.

Prompt counts (JS runtime characters, without tool catalog/context suffix):
- AGENT_SYSTEM before 8729 (raw CRLF source 8787), after 1697.
- optional workflow 1827, design 1083, media 2509, recovery 400, parameter 201.
- source-only metrics are in assistant-system-baseline.json. Actual injected system includes tool catalog and real original/pending context, and must be measured by root's harness; these are not a claim of full per-round size.

Suggested verification (root serial): test-agent-routing.mjs, test-agent-workflow-goal.mjs, browser scripts/qa/audit.html on isolated [::1] origin using allocated 3020-3039; no real network/model. Action-validation-feedback design assertions unchanged; original design example stays exact and is injected for brand/layout goals.


## Follow-up test contract maintenance

- scripts/test-agent-conversation-attachments.mjs loads the real pure agentWorkflowGoal module into its strict require whitelist. The previous two-value supplement loop is now seven explicit cases (no supplement, arbitrary execution instruction, canvas tool token, runId, assetId, modelId, and a missing photo/subject fact), each tested with successful save and failed save. Expected goal is exact original for instruction/process cases; accepted subject fact is checked against exact marker + normalized fact. Attachment save-before-plan, zero plan on save failure, context IDs, original user goal and selection assertions are unchanged. Source evidence now includes the helper.
- scripts/test-agent-conversation-runtime.mjs replaces the old appended-plan substring assertion with exact equality to turn.goal and explicit exclusion of the model-added execution plan. Original one-call, autonomous mode, frozen budget, conversation/source linkage checks are unchanged.
- scripts/test-agent-schema-regex-support.mjs AST-extracts actual assistantPresetSchema + ids and shared caption data declarations; imports only pure AI_PRESETS for that schema. Store imports are explicitly rejected in this extraction bundle. The schema joins the existing same forbidden-regex guard and Codex transport round-trip scan, with full real preset enum and caption shared-rule identity assertions.
- Searched the remaining supplement-marker assertions. test-agent-user-call-limits.mjs and test-agent-local-execution-scope.mjs intentionally construct already compiled historical goals to verify user-limit precedence/saved-source compatibility, and test-agent-goal-decision-schema.mjs embeds historical QA records. They do not exercise new conversation supplement creation, so their compatibility assertions remain unchanged.
- No test/build/precheck executed by this child during follow-up; root continues serial verification.
