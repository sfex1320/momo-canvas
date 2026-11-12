# B5 import paths (after)

Generated from the saved esbuild metafiles. `import-statement` is static; `dynamic-import` is a deferred import boundary. Paths describe bundler reachability, including code that may be removed from final output.

## narrative-store

Metafile: test-agent-script-narrative-review-metafile-after/storeBuilt.metafile.json; entry: `<stdin>`; inputs: 185.

No jszip/pdf-lib imports were reached.

## narrative-runtime

Metafile: test-agent-script-narrative-review-metafile-after/built.metafile.json; entry: `<stdin>`; inputs: 150.

No jszip/pdf-lib imports were reached.

## default-runtime

Metafile: test-agent-script-default-review-resume-metafile-after/built.metafile.json; entry: `<stdin>`; inputs: 150.

No jszip/pdf-lib imports were reached.

## product-agent

Metafile: product-agent-metafile-after/runtime.metafile.json; entry: `src/core/agentRuntime/runtime.ts`; inputs: 857.

### pdf-lib via src/core/poster/pdf.ts

Static-only path from entry: false.

```text
src/core/agentRuntime/runtime.ts --dynamic-import--> src/core/agentRuntime/designDelivery.ts
src/core/agentRuntime/designDelivery.ts --import-statement--> src/core/poster/pipeline.ts
src/core/poster/pipeline.ts --dynamic-import--> src/core/poster/pdf.ts
src/core/poster/pdf.ts --import-statement--> ../../momo智能画布/node_modules/.pnpm/pdf-lib@1.17.1/node_modules/pdf-lib/es/index.js
```

### jszip via src/core/quickElements.ts

Static-only path from entry: false.

```text
src/core/agentRuntime/runtime.ts --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/quickElements.ts
src/core/quickElements.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/dist/jszip.min.js
```

### jszip via src/core/partsAssembly.ts

Static-only path from entry: false.

```text
src/core/agentRuntime/runtime.ts --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/agentRuntime/multiStepParts.ts
src/core/agentRuntime/multiStepParts.ts --dynamic-import--> src/core/partsAssembly.ts
src/core/partsAssembly.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/dist/jszip.min.js
```

### jszip via src/core/agentRuntime/multiStepParts.ts

Static-only path from entry: false.

```text
src/core/agentRuntime/runtime.ts --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/agentRuntime/multiStepParts.ts
src/core/agentRuntime/multiStepParts.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/dist/jszip.min.js
```
