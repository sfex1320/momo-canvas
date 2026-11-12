# B5 import paths (before)

Generated from the saved esbuild metafiles. `import-statement` is static; `dynamic-import` is a deferred import boundary. Paths describe bundler reachability, including code that may be removed from final output.

## narrative-store

Metafile: test-agent-script-narrative-review-metafile-before/storeBuilt.metafile.json; entry: `<stdin>`; inputs: 912.

### pdf-lib via src/core/poster/pdf.ts

Static-only path from entry: false.

```text
<stdin> --import-statement--> src/core/agentRuntime/store.ts
src/core/agentRuntime/store.ts --import-statement--> src/core/agentRuntime/localExecutionScope.ts
src/core/agentRuntime/localExecutionScope.ts --import-statement--> src/core/stores/assetStore.ts
src/core/stores/assetStore.ts --import-statement--> src/core/stores/boardStore.ts
src/core/stores/boardStore.ts --import-statement--> src/core/stores/directorStore.ts
src/core/stores/directorStore.ts --import-statement--> src/core/directorMigration.ts
src/core/directorMigration.ts --import-statement--> src/core/directorEngine.ts
src/core/directorEngine.ts --import-statement--> src/core/skillEngine.ts
src/core/skillEngine.ts --import-statement--> src/core/runner.ts
src/core/runner.ts --import-statement--> src/core/nodeEdit.ts
src/core/nodeEdit.ts --dynamic-import--> src/core/poster/pipeline.ts
src/core/poster/pipeline.ts --dynamic-import--> src/core/poster/pdf.ts
src/core/poster/pdf.ts --import-statement--> ../../momo智能画布/node_modules/.pnpm/pdf-lib@1.17.1/node_modules/pdf-lib/cjs/index.js
```

### jszip via src/core/quickElements.ts

Static-only path from entry: false.

```text
<stdin> --import-statement--> src/core/agentRuntime/store.ts
src/core/agentRuntime/store.ts --import-statement--> src/core/agentRuntime/localExecutionScope.ts
src/core/agentRuntime/localExecutionScope.ts --import-statement--> src/core/stores/assetStore.ts
src/core/stores/assetStore.ts --import-statement--> src/core/stores/boardStore.ts
src/core/stores/boardStore.ts --import-statement--> src/core/stores/directorStore.ts
src/core/stores/directorStore.ts --import-statement--> src/core/directorMigration.ts
src/core/directorMigration.ts --import-statement--> src/core/directorEngine.ts
src/core/directorEngine.ts --import-statement--> src/core/skillEngine.ts
src/core/skillEngine.ts --import-statement--> src/core/runner.ts
src/core/runner.ts --dynamic-import--> src/core/agentRuntime/multiStepRunner.ts
src/core/agentRuntime/multiStepRunner.ts --import-statement--> src/core/agentRuntime/multiStepParts.ts
src/core/agentRuntime/multiStepParts.ts --dynamic-import--> src/core/quickElements.ts
src/core/quickElements.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/lib/index.js
```

### jszip via src/core/partsAssembly.ts

Static-only path from entry: false.

```text
<stdin> --import-statement--> src/core/agentRuntime/store.ts
src/core/agentRuntime/store.ts --import-statement--> src/core/agentRuntime/localExecutionScope.ts
src/core/agentRuntime/localExecutionScope.ts --import-statement--> src/core/stores/assetStore.ts
src/core/stores/assetStore.ts --import-statement--> src/core/stores/boardStore.ts
src/core/stores/boardStore.ts --import-statement--> src/core/stores/directorStore.ts
src/core/stores/directorStore.ts --import-statement--> src/core/directorMigration.ts
src/core/directorMigration.ts --import-statement--> src/core/directorEngine.ts
src/core/directorEngine.ts --import-statement--> src/core/skillEngine.ts
src/core/skillEngine.ts --import-statement--> src/core/runner.ts
src/core/runner.ts --dynamic-import--> src/core/agentRuntime/multiStepRunner.ts
src/core/agentRuntime/multiStepRunner.ts --import-statement--> src/core/agentRuntime/multiStepParts.ts
src/core/agentRuntime/multiStepParts.ts --dynamic-import--> src/core/partsAssembly.ts
src/core/partsAssembly.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/lib/index.js
```

### jszip via src/core/agentRuntime/multiStepParts.ts

Static-only path from entry: false.

```text
<stdin> --import-statement--> src/core/agentRuntime/store.ts
src/core/agentRuntime/store.ts --import-statement--> src/core/agentRuntime/localExecutionScope.ts
src/core/agentRuntime/localExecutionScope.ts --import-statement--> src/core/stores/assetStore.ts
src/core/stores/assetStore.ts --import-statement--> src/core/stores/boardStore.ts
src/core/stores/boardStore.ts --import-statement--> src/core/stores/directorStore.ts
src/core/stores/directorStore.ts --import-statement--> src/core/directorMigration.ts
src/core/directorMigration.ts --import-statement--> src/core/directorEngine.ts
src/core/directorEngine.ts --import-statement--> src/core/skillEngine.ts
src/core/skillEngine.ts --import-statement--> src/core/runner.ts
src/core/runner.ts --dynamic-import--> src/core/agentRuntime/multiStepRunner.ts
src/core/agentRuntime/multiStepRunner.ts --import-statement--> src/core/agentRuntime/multiStepParts.ts
src/core/agentRuntime/multiStepParts.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/lib/index.js
```

## narrative-runtime

Metafile: test-agent-script-narrative-review-metafile-before/built.metafile.json; entry: `<stdin>`; inputs: 493.

### pdf-lib via src/core/poster/pdf.ts

Static-only path from entry: false.

```text
<stdin> --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/quickElements.ts
src/core/quickElements.ts --import-statement--> src/core/nodeEdit.ts
src/core/nodeEdit.ts --dynamic-import--> src/core/poster/pipeline.ts
src/core/poster/pipeline.ts --dynamic-import--> src/core/poster/pdf.ts
src/core/poster/pdf.ts --import-statement--> ../../momo智能画布/node_modules/.pnpm/pdf-lib@1.17.1/node_modules/pdf-lib/cjs/index.js
```

### jszip via src/core/quickElements.ts

Static-only path from entry: false.

```text
<stdin> --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/quickElements.ts
src/core/quickElements.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/lib/index.js
```

### jszip via src/core/partsAssembly.ts

Static-only path from entry: false.

```text
<stdin> --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/agentRuntime/multiStepParts.ts
src/core/agentRuntime/multiStepParts.ts --dynamic-import--> src/core/partsAssembly.ts
src/core/partsAssembly.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/lib/index.js
```

### jszip via src/core/agentRuntime/multiStepParts.ts

Static-only path from entry: false.

```text
<stdin> --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/agentRuntime/multiStepParts.ts
src/core/agentRuntime/multiStepParts.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/lib/index.js
```

## default-runtime

Metafile: test-agent-script-default-review-resume-metafile-before/built.metafile.json; entry: `<stdin>`; inputs: 493.

### pdf-lib via src/core/poster/pdf.ts

Static-only path from entry: false.

```text
<stdin> --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/quickElements.ts
src/core/quickElements.ts --import-statement--> src/core/nodeEdit.ts
src/core/nodeEdit.ts --dynamic-import--> src/core/poster/pipeline.ts
src/core/poster/pipeline.ts --dynamic-import--> src/core/poster/pdf.ts
src/core/poster/pdf.ts --import-statement--> ../../momo智能画布/node_modules/.pnpm/pdf-lib@1.17.1/node_modules/pdf-lib/cjs/index.js
```

### jszip via src/core/quickElements.ts

Static-only path from entry: false.

```text
<stdin> --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/quickElements.ts
src/core/quickElements.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/lib/index.js
```

### jszip via src/core/partsAssembly.ts

Static-only path from entry: false.

```text
<stdin> --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/agentRuntime/multiStepParts.ts
src/core/agentRuntime/multiStepParts.ts --dynamic-import--> src/core/partsAssembly.ts
src/core/partsAssembly.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/lib/index.js
```

### jszip via src/core/agentRuntime/multiStepParts.ts

Static-only path from entry: false.

```text
<stdin> --dynamic-import--> src/core/agentRuntime/multiStepHuman.ts
src/core/agentRuntime/multiStepHuman.ts --dynamic-import--> src/core/agentRuntime/multiStepParts.ts
src/core/agentRuntime/multiStepParts.ts --dynamic-import--> ../../momo智能画布/node_modules/.pnpm/jszip@3.10.1/node_modules/jszip/lib/index.js
```

## product-agent

Metafile: product-agent-metafile-before/runtime.metafile.json; entry: `src/core/agentRuntime/runtime.ts`; inputs: 857.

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
