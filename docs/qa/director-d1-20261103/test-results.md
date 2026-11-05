| 命令 | 退出码 | 日志 |
|---|---:|---|
| npx tsc --noEmit | 0 | [日志](logs/01-noEmit.log) |
| npm run build | 0 | [日志](logs/02-build.log) |
| node scripts/test-director-persistence.mjs | 0 | [日志](logs/03-test-director-persistence.log) |
| node scripts/test-director-prompt-persistence.mjs | 0 | [日志](logs/04-test-director-prompt-persistence.log) |
| node scripts/test-director-delivery.mjs | 0 | [日志](logs/05-test-director-delivery.log) |
| node scripts/test-director-visual-review.mjs | 0 | [日志](logs/06-test-director-visual-review.log) |
| node scripts/test-director-budget-freeze.mjs | 0 | [日志](logs/07-test-director-budget-freeze.log) |
| node scripts/test-comfy-catalog-sync.mjs | 0 | [日志](logs/08-test-comfy-catalog-sync.log) |
| node scripts/test-hotkeys.mjs | 0 | [日志](logs/09-test-hotkeys.log) |
| node scripts/test-background-run.mjs | 0 | [日志](logs/10-test-background-run.log) |
| node scripts/test-agent-conversation-ui.mjs | 1 | [日志](logs/11-test-agent-conversation-ui.log) |
| node scripts/test-agent-current-output-selection.mjs | 0 | [日志](logs/12-test-agent-current-output-selection.log) |
| node scripts/test-agent-director-controls.mjs | 0 | [日志](logs/13-test-agent-director-controls.log) |
| node scripts/test-agent-initial-manual-video.mjs --out=docs/qa/director-d1-20261103/extended/initial-manual-video-corrected-1793698655841 | 1 | [日志](logs/initial-manual-video-corrected.log) |
| node scripts/test-b3-ui.mjs | 0 | [日志](logs/15-test-b3-ui.log) |
| node scripts/test-codex-default-toggle.mjs | 0 | [日志](logs/16-test-codex-default-toggle.log) |
| node scripts/test-provider-routing.mjs | 0 | [日志](logs/17-test-provider-routing.log) |
| node scripts/test-agent-conversation-journal.mjs | 1 | [日志](logs/18-test-agent-conversation-journal.log) |
| node scripts/test-agent-conversation-design.mjs | 1 | [日志](logs/19-test-agent-conversation-design.log) |
| node scripts/test-agent-conversation-parameter-tools.mjs | 1 | [日志](logs/20-test-agent-conversation-parameter-tools.log) |
| node scripts/test-agent-conversation-asset-input.mjs | 1 | [日志](logs/21-test-agent-conversation-asset-input.log) |
| node scripts/test-agent-conversation-manual-media.mjs --out=docs/qa/director-d1-20261103/extended/test-agent-conversation-manual-media-1793698304629 | 1 | [日志](logs/22-test-agent-conversation-manual-media-1793698304629.log) |
| node scripts/test-agent-image-size-update.mjs | 0 | [日志](logs/23-test-agent-image-size-update.log) |
| node scripts/test-agent-image-size-policy.mjs | 1 | [日志](logs/24-test-agent-image-size-policy.log) |
| node scripts/test-agent-video-duration-update.mjs | 1 | [日志](logs/25-test-agent-video-duration-update.log) |
| node scripts/test-agent-video-duration-text-group.mjs | 1 | [日志](logs/26-test-agent-video-duration-text-group.log) |
| node scripts/test-agent-video-duration-policy.mjs | 1 | [日志](logs/27-test-agent-video-duration-policy.log) |
| node scripts/test-agent-video-duration-contract.mjs | 1 | [日志](logs/28-test-agent-video-duration-contract.log) |
| node scripts/test-agent-middle-input-rebind.mjs | 1 | [日志](logs/29-test-agent-middle-input-rebind.log) |
| node scripts/test-agent-middle-input-director.mjs | 1 | [日志](logs/30-test-agent-middle-input-director.log) |
| node scripts/test-agent-user-image-replacement.mjs | 1 | [日志](logs/31-test-agent-user-image-replacement.log) |
| node scripts/test-agent-output-source-identity.mjs | 1 | [日志](logs/32-test-agent-output-source-identity.log) |
| node scripts/test-agent-replacement-source-paths.mjs | 0 | [日志](logs/33-test-agent-replacement-source-paths.log) |
| node scripts/test-agent-design-variant-rework.mjs | 0 | [日志](logs/34-test-agent-design-variant-rework.log) |
| node scripts/test-agent-design-delivery-lifecycle.mjs | 1 | [日志](logs/35-test-agent-design-delivery-lifecycle.log) |
| node scripts/test-agent-bible-current-source-contract.mjs | 0 | [日志](logs/36-test-agent-bible-current-source-contract.log) |
| node scripts/test-agent-director-bridge.mjs | 1 | [日志](logs/37-test-agent-director-bridge.log) |
| node scripts/test-agent-director-review-quality.mjs | 0 | [日志](logs/38-test-agent-director-review-quality.log) |
| node scripts/test-agent-content-persistence.mjs | 1 | [日志](logs/39-test-agent-content-persistence.log) |
| node scripts/test-agent-content-scheduler.mjs | 1 | [日志](logs/40-test-agent-content-scheduler.log) |
| node scripts/test-agent-goal-supervisor.mjs | 1 | [日志](logs/41-test-agent-goal-supervisor.log) |
| node scripts/test-agent-goal-integration.mjs | 1 | [日志](logs/42-test-agent-goal-integration.log) |
| node scripts/test-agent-film-post-audio-confirmation.mjs | 1 | [日志](logs/43-test-agent-film-post-audio-confirmation.log) |
| node scripts/test-agent-comfy-recovery.mjs | 1 | [日志](logs/44-test-agent-comfy-recovery.log) |
| node scripts/test-agent-creative-scope.mjs | 1 | [日志](logs/45-test-agent-creative-scope.log) |
| node scripts/test-agent-produced-group-video-frames.mjs | 1 | [日志](logs/46-test-agent-produced-group-video-frames.log) |
| node scripts/test-agent-review-stability.mjs | 1 | [日志](logs/47-test-agent-review-stability.log) |
| node scripts/test-agent-text-only-task-scope.mjs | 1 | [日志](logs/48-test-agent-text-only-task-scope.log) |
| node scripts/test-agent-video-frame-batch-input.mjs | 1 | [日志](logs/49-test-agent-video-frame-batch-input.log) |
| node scripts/test-director-prompt-review.mjs | 1 | [日志](logs/50-test-director-prompt-review.log) |
| node scripts/test-director-apimart-frame-lifecycle.mjs | 0 | [日志](logs/51-test-director-apimart-frame-lifecycle.log) |
| node scripts/test-director-audio-title-render.mjs | 1 | [日志](logs/52-test-director-audio-title-render.log) |
| node scripts/test-director-capability-project-scope.mjs | 1 | [日志](logs/53-test-director-capability-project-scope.log) |
| node scripts/test-director-p1-timeline.mjs | 0 | [日志](logs/54-test-director-p1-timeline.log) |
| node scripts/test-director-reference-memory.mjs | 0 | [日志](logs/55-test-director-reference-memory.log) |
| node scripts/test-director-stale-output.mjs | 0 | [日志](logs/56-test-director-stale-output.log) |
| node scripts/test-director-time-map.mjs | 1 | [日志](logs/57-test-director-time-map.log) |
| node scripts/test-director-visual-context.mjs | 0 | [日志](logs/58-test-director-visual-context.log) |
| node scripts/test-no-native-select.mjs | 0 | [日志](logs/59-test-no-native-select.log) |
| node scripts/qa/canvas-hotkeys.mjs | 0 | [日志](logs/60-canvas-hotkeys.log) |
| node scripts/qa/ux-audit-interactions.mjs | 0 | [日志](logs/61-ux-audit-interactions.log) |
| node scripts/qa/background-run.mjs | 0 | [日志](logs/62-background-run.log) |
| node scripts/qa/ui-fixes.mjs | 0 | [日志](logs/63-ui-fixes.log) |
| node scripts/qa/director-d1.mjs | 0 | [日志](logs/browser-final.log) |
| node scripts/test-director-checkpoint-errors.mjs | 0 | [日志](logs/checkpoint-errors.log) |
| node scripts/qa/director-d1-review.mjs | 0 | [日志](logs/screenshot-review.log) |
