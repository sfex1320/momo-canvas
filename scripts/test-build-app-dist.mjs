/** G盘受控子命令回归：不运行真实模型、Tauri构建或collector。 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const candidate = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(candidate, 'package.json'), 'utf8'))
assert.equal(pkg.scripts['app:dist'], 'node scripts/build-app-dist.mjs', '原入口无参collect与新合同冲突')
const hash = b => createHash('sha256').update(b).digest('hex')
const evidence = resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/build-app-dist');
const tests = join(evidence, 'fixtures-' + Date.now())
mkdirSync(tests, { recursive: true })
const emit = (root, p, text) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text) }
const childCommon = `const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const root=process.cwd();const mode=process.env.FIXTURE_MODE;const put=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s)};const mark=s=>fs.appendFileSync('sequence.log',s+'\\n');`
const canonicalRed = process.argv.includes('--expect-canonical-red')
function fixture(mode) {
  const root = join(tests, mode)
  mkdirSync(root)
  emit(root, 'package.json', JSON.stringify(pkg))
  emit(root, 'scripts/build-app-dist.mjs', readFileSync(join(candidate, 'scripts/build-app-dist.mjs')))
  emit(root, 'src-tauri/Cargo.toml', '[package]\nname = "momo-canvas"\n')
  emit(root, 'src-tauri/Cargo.lock', 'fixture-cargo-lock')
  emit(root, 'pnpm-lock.yaml', 'fixture-pnpm-lock')
  emit(root, 'scripts/production-models.json', '{"models":[]}')
  const resources = {}
  const pePaths = ['src-tauri/target/release/momo-canvas.exe', ...Array.from({ length: 6 }, (_, i) => 'src-tauri/target/release/runtime' + i + '.dll'), ...Array.from({ length: 6 }, (_, i) => 'src-tauri/resources/runtime/prepared/app-local/runtime' + i + '.dll')]
  for (const [i, p] of pePaths.entries()) emit(root, p, Buffer.from('MZ-fixture-' + i))
  const runtimeFiles = pePaths.slice(7).map(p => ({ destination: p.split('/prepared/')[1], bytes: readFileSync(join(root, p)).length, sha256: hash(readFileSync(join(root, p))), source: 'G:/verified-fixture-source/' + p.split('/').at(-1), license: 'Fixture runtime redistribution terms' }))
  for (const f of runtimeFiles) resources['resources/runtime/prepared/' + f.destination] = f.destination
  emit(root, 'src-tauri/resources/runtime/licenses/LICENSE.txt', 'fixture-license')
  const sourceInfo = { sourceKind: 'fixed-installed-official-redist-and-existing-verified-G-ORT-cache', vsRedistVersion: '14.44.35112', nativeOrtVersion: '1.28.0', nativeOrtCommit: 'a'.repeat(40), directMLVersion: '1.15.4', nativeOrtArchiveSHA256: 'b'.repeat(64) }
  const licenses = [{ path: 'src-tauri/resources/runtime/licenses/LICENSE.txt', bytes: 15, sha256: hash('fixture-license') }]
  emit(root, 'tools/vector/runtime-extras.lock.json', JSON.stringify({ schemaVersion: 1, ...sourceInfo, nativeOrtDistributionURL: 'https://fixture.invalid/runtime', entries: runtimeFiles, licenses, modelsDownloaded: false, systemInstallation: false }))
  emit(root, 'src-tauri/resources/runtime/prepared/runtime-extras.json', JSON.stringify({ schemaVersion: 1, ...sourceInfo, lockSHA256: hash(readFileSync(join(root, 'tools/vector/runtime-extras.lock.json'))), files: runtimeFiles, licenses, systemInstalled: false, modelsDownloaded: false }))
  emit(root, 'src-tauri/tauri.conf.json', JSON.stringify({ productName: 'MOMO-Canvas', version: '0.7.0', bundle: { resources, createUpdaterArtifacts: true } }))
  emit(root, 'src-tauri/target/release/bundle/nsis/MOMO-Canvas_0.7.0_x64-old-setup.exe', 'old-same-version')
  emit(root, 'src-tauri/target/release/bundle/nsis/MOMO-Canvas_0.7.0_x64-setup.exe', 'old-same-path')
  emit(root, 'src-tauri/target/release/bundle/nsis/MOMO-Canvas_0.7.0_x64-setup.exe.sig', 'old-sig')
  emit(root, 'APP/keep.txt', '用户旧APP保留')
  // 子命令用.cjs实体；mjs入口只转交，避免fixture依赖包管理器或真实工具。
  emit(root, 'scripts/prepare-release-models.cjs', childCommon + `mark('prepare');if(mode==='prepare-fail')process.exit(7);`)
  emit(root, 'scripts/prepare-release-models.mjs', `import './prepare-release-models.cjs'`)
  emit(root, 'node_modules/@tauri-apps/cli/package.json', '{"type":"commonjs"}')
  emit(root, 'node_modules/@tauri-apps/cli/tauri.js', childCommon + `mark('build');put('CLI-ARGS.json',JSON.stringify(process.argv.slice(2)));if(mode==='build-fail')process.exit(8);if(mode!=='stale-installer'){put('src-tauri/target/release/bundle/nsis/MOMO-Canvas_0.7.0_x64-setup.exe','new-installer');if(mode!=='stale-sig')put('src-tauri/target/release/bundle/nsis/MOMO-Canvas_0.7.0_x64-setup.exe.sig','new-sig');put('src-tauri/target/release/bundle/nsis/MOMO-Canvas_9.9.9_x64-setup.exe','other-version');put('src-tauri/target/release/bundle/nsis/orphan_0.7.0.exe.sig','orphan');}if(mode==='fresh-main')put('src-tauri/target/release/momo-canvas.exe','MZ-new-main');`)
  emit(root, 'scripts/collect-fixture.cjs', childCommon + `mark('collect');const args=process.argv.slice(2);if(args.length!==4||args[0]!=='--out-dir'||args[2]!=='--build-evidence')throw Error('显式collector参数合同');const out=args[1],evidence=JSON.parse(fs.readFileSync(args[3],'utf8'));if(fs.existsSync(out))throw Error('目标必须新建');for(const row of evidence.files){const b=fs.readFileSync(path.join(root,row.path));if(row.bytes!==b.length||row.sha256!==crypto.createHash('sha256').update(b).digest('hex'))throw Error('SHA门');}const binary=evidence.files.filter(r=>/\\.(exe|dll)$/i.test(r.path)&&!r.path.includes('/bundle/'));if(binary.length!==13)throw Error('13个PE缺项');put('COLLECTED.json',JSON.stringify({args,evidence,env:{TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR,CARGO_TARGET_DIR:process.env.CARGO_TARGET_DIR,ORT_CACHE_DIR:process.env.ORT_CACHE_DIR}}));const portable=path.join(out,'MOMO-Canvas_0.7.0_portable');put(path.join(portable,'MOMO-Canvas.exe'),mode==='bad-portable'?'MZ-tampered':fs.readFileSync('src-tauri/target/release/momo-canvas.exe'));put(path.join(portable,'portable.txt'),'portable');if(mode==='collect-fail')process.exit(9);`)
  emit(root, 'scripts/collect-app.mjs', `import './collect-fixture.cjs'`)
  emit(root, 'scripts/sync-packaged-desktop-shortcut.ps1', `
param([string]$Target, [string]$ExpectedSha256)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Content -LiteralPath 'sequence.log' -Value 'shortcut'
if ($env:FIXTURE_MODE -eq 'shortcut-fail') { throw 'synthetic shortcut write failure' }
$hasher = [Security.Cryptography.SHA256]::Create()
try { $hash = [BitConverter]::ToString($hasher.ComputeHash([IO.File]::ReadAllBytes($Target))).Replace('-', '') }
finally { $hasher.Dispose() }
if ($hash -ne $ExpectedSha256) { throw 'shortcut target does not match the fresh build' }
[pscustomobject]@{ status = 'updated'; path = Join-Path (Get-Location).Path 'fixture.lnk'; target = $Target } | ConvertTo-Json -Compress
`)
  if (mode === 'bad-runtime') emit(root, pePaths[9], 'tampered')
  if (mode === 'forged-runtime-meta' || mode === 'forged-license-meta') {
    const metaPath = 'src-tauri/resources/runtime/prepared/runtime-extras.json'
    const meta = JSON.parse(readFileSync(join(root, metaPath), 'utf8'))
    const target = mode === 'forged-runtime-meta' ? pePaths[9] : licenses[0].path
    const item = mode === 'forged-runtime-meta' ? meta.files[0] : meta.licenses[0]
    const forged = Buffer.from('forged bytes with matching self-reported metadata')
    emit(root, target, forged)
    item.bytes = forged.length; item.sha256 = hash(forged)
    emit(root, metaPath, JSON.stringify(meta))
  }
  return root
}
const rows = []
// 用旧顺序实际跑三个受控子命令，原无参collector会在最后一步RED。
const legacy = fixture('legacy-control')
const legacyEnv = { ...process.env, FIXTURE_MODE: 'legacy-control', TEMP: join(legacy, 'tmp'), TMP: join(legacy, 'tmp'), TMPDIR: join(legacy, 'tmp') }
const legacySteps = []
for (const args of [['scripts/prepare-release-models.mjs'], ['node_modules/@tauri-apps/cli/tauri.js', 'build'], ['scripts/collect-app.mjs']]) {
  const r = spawnSync(process.execPath, args, { cwd: legacy, env: legacyEnv, encoding: 'utf8', timeout: 30000 })
  legacySteps.push({ command: args, exit: r.status, stderr: r.stderr })
}
assert.deepEqual(legacySteps.map(s => s.exit), [0, 0, 1])
assert.match(legacySteps[2].stderr, /显式collector参数合同/)
writeFileSync(join(evidence, 'LEGACY-CONTROL-RED.json'), JSON.stringify({ controlledChildrenOnly: true, steps: legacySteps }, null, 2))
for (const mode of ['fresh-main', 'reuse-main', 'stale-installer', 'stale-sig', 'prepare-fail', 'build-fail', 'collect-fail', 'bad-portable', 'shortcut-fail', 'bad-runtime', 'bad-target', 'forged-runtime-meta', 'forged-license-meta']) {
  const root = fixture(mode)
  const canonicalBefore = hash(readFileSync(join(root, 'tools/vector/runtime-extras.lock.json')))
  const env = { ...process.env, FIXTURE_MODE: mode, TEMP: join(root, 'tmp'), TMP: join(root, 'tmp'), TMPDIR: join(root, 'tmp'), CARGO_TARGET_DIR: mode === 'bad-target' ? 'C:/forbidden-target' : join(root, 'src-tauri/target') }
  const r = spawnSync(process.execPath, [join(root, 'scripts/build-app-dist.mjs')], { cwd: root, env, encoding: 'utf8', timeout: 30000 })
  const forgery = mode.startsWith('forged-')
  const success = ['fresh-main', 'reuse-main', 'stale-sig'].includes(mode) || (canonicalRed && forgery)
  assert.equal(r.status, success ? 0 : 1, mode + ': ' + r.stderr)
  const sequence = existsSync(join(root, 'sequence.log')) ? readFileSync(join(root, 'sequence.log'), 'utf8').trim().split('\n') : []
  const expected = success || mode === 'shortcut-fail' ? ['prepare', 'build', 'collect', 'shortcut']
    : ['collect-fail', 'bad-portable'].includes(mode) ? ['prepare', 'build', 'collect']
    : mode === 'prepare-fail' ? ['prepare']
    : ['build-fail', 'stale-installer'].includes(mode) ? ['prepare', 'build'] : []
  assert.deepEqual(sequence, expected, mode + '顺序/失败短路')
  assert.equal(hash(readFileSync(join(root, 'tools/vector/runtime-extras.lock.json'))), canonicalBefore, mode + ' canonical lock逐字未变')
  if (sequence.includes('build')) assert.deepEqual(JSON.parse(readFileSync(join(root, 'CLI-ARGS.json'), 'utf8')), ['build', '--config', JSON.stringify({ bundle: { useLocalToolsDir: true } })])
  assert.equal(readFileSync(join(root, 'APP/keep.txt'), 'utf8'), '用户旧APP保留')
  if (sequence.includes('collect')) {
    const outputRoot = join(root, 'work/app-dist')
    const receipt = JSON.parse(readFileSync(join(outputRoot, readdirSync(outputRoot)[0], 'run-result.json'), 'utf8'))
    if (success) {
      assert.equal(receipt.desktopShortcut.status, 'updated')
      assert.equal(receipt.desktopShortcut.target, join(receipt.output, 'MOMO-Canvas_0.7.0_portable', 'MOMO-Canvas.exe'))
    }
    if (mode === 'shortcut-fail') {
      assert.equal(receipt.status, 'collected')
      assert.equal(receipt.desktopShortcut.status, 'failed')
    }
  }
  if (success) {
    const got = JSON.parse(readFileSync(join(root, 'COLLECTED.json'), 'utf8'))
    assert.ok(got.args[1].startsWith(join(root, 'work/app-dist')))
    assert.equal(existsSync(got.args[1]), true)
    const selected = got.evidence.files.filter(f => f.path.includes('/bundle/')).map(f => f.path)
    assert.deepEqual(selected, ['src-tauri/target/release/bundle/nsis/MOMO-Canvas_0.7.0_x64-setup.exe', ...(mode === 'stale-sig' ? [] : ['src-tauri/target/release/bundle/nsis/MOMO-Canvas_0.7.0_x64-setup.exe.sig'])])
    assert.equal(got.evidence.releaseBinaries.find(f => f.path.endsWith('momo-canvas.exe')).reused, mode !== 'fresh-main')
    for (const value of Object.values(got.env)) assert.match(value, /^[gG]:[\\/]/)
  } else if (!sequence.includes('collect')) assert.equal(existsSync(join(root, 'COLLECTED.json')), false)
  rows.push({ mode, passed: true, exit: r.status, sequence, canonicalLockUnchanged: true, canonicalLockSHA256: canonicalBefore, collectorReached: sequence.includes('collect') })
}
writeFileSync(join(evidence, canonicalRed ? 'CANONICAL-RED.json' : 'TEST-RESULT.json'), JSON.stringify({ canonicalRed, controlledChildrenOnly: true, realBuild: false, realCollector: false, modelCalled: false, cases: rows }, null, 2))
console.log(JSON.stringify({ passed: rows.length, failed: 0, controlledChildrenOnly: true }))
