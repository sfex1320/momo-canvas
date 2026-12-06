// 公开发行入口：保留模型准备→Tauri build→原collector；每次输出独立G目录和本轮证据。
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const release = join(root, 'src-tauri/target/release'), bundle = join(release, 'bundle')
const json = p => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
const under = (parent, p) => { const rel = relative(parent, p); return rel !== '' && !isAbsolute(rel) && !rel.startsWith('..') }
const noLinks = p => {
  for (let at = resolve(p); ; at = dirname(at)) {
    if (existsSync(at) && lstatSync(at).isSymbolicLink()) throw Error('拒绝链接路径：' + at)
    if (dirname(at) === at) break
  }
}
const inDir = (base, name) => {
  if (typeof name !== 'string' || isAbsolute(name) || /^[A-Za-z]:/.test(name)) throw Error('资源路径无效')
  const p = resolve(base, name)
  if (!under(base, p)) throw Error('资源路径越界：' + name)
  noLinks(p)
  return p
}
async function digest(p) {
  const hash = createHash('sha256')
  for await (const part of createReadStream(p)) hash.update(part)
  return hash.digest('hex')
}
async function describe(p) {
  noLinks(p)
  const s = statSync(p, { bigint: true })
  if (!s.isFile()) throw Error('预期文件：' + p)
  return { path: relative(root, p).replaceAll('\\', '/'), bytes: Number(s.size), sha256: await digest(p), mtimeNs: String(s.mtimeNs) }
}
function files(p) {
  if (!existsSync(p)) return []
  noLinks(p)
  return statSync(p).isDirectory() ? readdirSync(p).sort().flatMap(name => files(join(p, name))) : [p]
}
const releaseFiles = () => existsSync(release) ? readdirSync(release).sort().map(name => join(release, name)).filter(p => statSync(p).isFile() && /\.(exe|dll)$/i.test(p)) : []
async function runtimeReady() {
  const prepared = join(root, 'src-tauri/resources/runtime/prepared')
  const lockPath = join(root, 'tools/vector/runtime-extras.lock.json'), lock = json(lockPath)
  const meta = json(join(prepared, 'runtime-extras.json'))
  if (lock.schemaVersion !== 1 || !Array.isArray(lock.entries) || !lock.entries.length || !Array.isArray(lock.licenses) || !lock.licenses.length || lock.modelsDownloaded !== false || lock.systemInstallation !== false) throw Error('runtime canonical锁格式无效')
  const sourceFields = ['sourceKind', 'vsRedistVersion', 'nativeOrtVersion', 'nativeOrtCommit', 'directMLVersion', 'nativeOrtArchiveSHA256']
  if (sourceFields.some(key => typeof lock[key] !== 'string' || !lock[key])) throw Error('runtime canonical来源版本无效')
  for (const [base, rows, field] of [[prepared, lock.entries, 'destination'], [root, lock.licenses, 'path']]) {
    if (rows.some(item => !Number.isSafeInteger(item.bytes) || item.bytes <= 0 || !/^[0-9a-f]{64}$/.test(item.sha256))) throw Error('runtime canonical大小/SHA无效')
    if (new Set(rows.map(item => inDir(base, item[field]).toLowerCase())).size !== rows.length) throw Error('runtime canonical目标重复')
  }
  if (lock.entries.some(item => typeof item.source !== 'string' || !item.source || typeof item.license !== 'string' || !item.license)) throw Error('runtime canonical来源/许可无效')
  const expected = { schemaVersion: 1, ...Object.fromEntries(sourceFields.map(key => [key, lock[key]])),
    lockSHA256: await digest(lockPath), files: lock.entries, licenses: lock.licenses,
    systemInstalled: lock.systemInstallation, modelsDownloaded: lock.modelsDownloaded }
  if (!isDeepStrictEqual(meta, expected)) throw Error('runtime prepared与canonical锁来源/条目/许可不符')
  for (const [base, rows, field] of [[prepared, lock.entries, 'destination'], [root, lock.licenses, 'path']]) {
    for (const item of rows) {
      const p = inDir(base, item[field]), actual = await describe(p)
      if (actual.bytes !== item.bytes || actual.sha256 !== item.sha256) throw Error('runtime prepared文件/许可SHA不符：' + item[field])
    }
  }
}
async function main() {
  if (process.argv.length !== 2) throw Error('app:dist不接受额外参数')
  if (!/^[gG]:[\\/]/.test(root)) throw Error('app:dist须在项目G盘执行')
  noLinks(root)
  const target = join(root, 'src-tauri/target')
  if (process.env.CARGO_TARGET_DIR && resolve(process.env.CARGO_TARGET_DIR).toLowerCase() !== target.toLowerCase()) throw Error('CARGO_TARGET_DIR须为本项目既有target，collector不读取其它target')
  noLinks(target)
  await runtimeReady() // 只校验现成prepared；不重新运行preparer。
  const out = join(root, 'work/app-dist', new Date().toISOString().replaceAll(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8))
  noLinks(out)
  mkdirSync(dirname(out), { recursive: true })
  mkdirSync(out, { recursive: false })
  const app = join(out, 'APP'), evidencePath = join(out, 'build-evidence.json')
  for (const rel of ['tmp', 'cache/npm', 'cache/pnpm', 'cache/xdg']) mkdirSync(join(out, rel), { recursive: true })
  const env = { ...process.env, TEMP: join(out, 'tmp'), TMP: join(out, 'tmp'), TMPDIR: join(out, 'tmp'),
    CARGO_HOME: 'G:/CodexData/cache/cargo', CARGO_TARGET_DIR: target, ORT_CACHE_DIR: join(root, 'work/build-cache/ort'),
    npm_config_cache: join(out, 'cache/npm'), npm_config_store_dir: join(out, 'cache/pnpm'), XDG_CACHE_HOME: join(out, 'cache/xdg') }
  env.PATH = [dirname(process.execPath), join(process.env.APPDATA || 'C:/Users/96311/AppData/Roaming', 'npm'), process.env.PATH].join(process.platform === 'win32' ? ';' : ':')
  for (const key of ['CARGO_HOME', 'ORT_CACHE_DIR']) noLinks(env[key])
  const locked = ['package.json', 'pnpm-lock.yaml', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', 'src-tauri/tauri.conf.json',
    'scripts/production-models.json', 'scripts/prepare-release-models.mjs', 'scripts/collect-app.mjs', 'scripts/build-app-dist.mjs',
    'scripts/sync-packaged-desktop-shortcut.ps1',
    'tools/vector/runtime-extras.lock.json', 'src-tauri/resources/runtime/prepared/runtime-extras.json']
  const sourceBefore = Object.fromEntries(await Promise.all(locked.map(async p => [p, await digest(join(root, p))])))
  const stable = async () => {
    for (const [p, hash] of Object.entries(sourceBefore)) if (await digest(join(root, p)) !== hash) throw Error('构建输入/锁在本轮变化：' + p)
  }
  const commands = []
  const run = args => {
    commands.push([process.execPath, ...args])
    const result = spawnSync(process.execPath, args, { cwd: root, env, stdio: 'inherit' })
    if (result.error || result.status !== 0) throw Error('子命令失败：' + args[0] + '，退出=' + result.status + (result.signal ? '，signal=' + result.signal : ''))
  }
  const receipt = { status: 'running', commands, output: app, sourceBefore, modelOrGuiValidation: false, qualityAccepted: false }
  try {
    run(['scripts/prepare-release-models.mjs'])
    await stable()
    const before = new Map()
    const priorFiles = [...files(bundle), ...releaseFiles()]
    for (const p of new Set(priorFiles)) before.set(p, await describe(p))
    // 官方schema支持target/.tauri工具缓存，避免WiX/NSIS回写用户C盘缓存。
    run(['node_modules/@tauri-apps/cli/tauri.js', 'build', '--config', JSON.stringify({ bundle: { useLocalToolsDir: true } })])
    await stable()
    await runtimeReady()
    const conf = json(join(root, 'src-tauri/tauri.conf.json'))
    const pkg = (readFileSync(join(root, 'src-tauri/Cargo.toml'), 'utf8').match(/^\s*name\s*=\s*"([^"]+)"/m) || [])[1]
    if (!pkg) throw Error('缺少Cargo主程序名称')
    const mainExe = join(release, pkg.toLowerCase() + '.exe')
    if (!existsSync(mainExe)) throw Error('成功build后缺少主EXE')
    const evidence = new Map(), releaseBinaries = []
    const add = async p => {
      const row = await describe(p)
      evidence.set(p, { path: row.path, bytes: row.bytes, sha256: row.sha256 })
      return row
    }
    for (const p of [mainExe, ...releaseFiles().filter(p => /\.dll$/i.test(p))]) {
      const current = await add(p), old = before.get(p)
      releaseBinaries.push({ ...current, reused: !!old && old.bytes === current.bytes && old.sha256 === current.sha256,
        observedRewrite: !old || old.mtimeNs !== current.mtimeNs })
    }
    for (const source of Object.keys(conf.bundle?.resources || {})) {
      const p = resolve(root, 'src-tauri', source)
      if (!under(root, p) || !existsSync(p)) throw Error('发行资源缺失或越界：' + source)
      for (const resource of files(p)) if (/\.(exe|dll)$/i.test(resource)) await add(resource)
    }
    const version = String(conf.version || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (!version) throw Error('缺少本轮发行版本')
    const matchesVersion = new RegExp('(^|[_-])' + version + '([_.-]|$)')
    const fresh = current => { const old = before.get(resolve(root, current.path)); return !old || old.sha256 !== current.sha256 || old.bytes !== current.bytes || old.mtimeNs !== current.mtimeNs }
    const installers = []
    for (const p of files(bundle).filter(p => /\.(exe|msi)$/i.test(p) && matchesVersion.test(basename(p)))) {
      const current = await describe(p)
      if (fresh(current)) { installers.push(p); await add(p) }
    }
    if (!installers.length) throw Error('本轮没有新建/重写的当前版本安装器；拒绝认领旧同版本包')
    for (const installer of installers) {
      const sig = installer + '.sig'
      if (existsSync(sig) && fresh(await describe(sig))) await add(sig)
    }
    writeFileSync(evidencePath, JSON.stringify({ schemaVersion: 1, productName: conf.productName, version: conf.version,
      files: [...evidence.values()].sort((a, b) => a.path.localeCompare(b.path)), releaseBinaries,
      buildSucceeded: true, sourceAndLockUnchanged: true, sourceBefore, qualityAccepted: false }, null, 2) + '\n', { flag: 'wx' })
    run(['scripts/collect-app.mjs', '--out-dir', app, '--build-evidence', evidencePath])
    receipt.status = 'collected'
    console.log('[发行] 本轮新输出：' + app)
    const portableExe = join(app, `${conf.productName}_${conf.version}_portable`, `${conf.productName}.exe`)
    const expectedSha256 = evidence.get(mainExe).sha256
    if (!under(app, portableExe) || (await describe(portableExe)).sha256 !== expectedSha256) {
      throw Error('本次便携主程序校验不符，未更新桌面快捷方式')
    }
    const args = ['-NoProfile', '-NonInteractive', '-File', join(root, 'scripts/sync-packaged-desktop-shortcut.ps1'),
      '-Target', portableExe, '-ExpectedSha256', expectedSha256]
    commands.push(['powershell.exe', ...args])
    const shortcut = spawnSync('powershell.exe', args, { cwd: root, env, encoding: 'utf8', windowsHide: true })
    if (shortcut.error || shortcut.status !== 0) {
      throw Error('桌面快捷方式更新失败：' + (shortcut.error?.message || shortcut.stderr?.trim() || shortcut.status))
    }
    const desktopShortcut = JSON.parse(shortcut.stdout)
    if (!['created', 'updated', 'unchanged'].includes(desktopShortcut.status) ||
        !isAbsolute(desktopShortcut.path) || desktopShortcut.target.toLowerCase() !== portableExe.toLowerCase()) {
      throw Error('桌面快捷方式的核对结果与本轮便携主程序不符')
    }
    receipt.desktopShortcut = desktopShortcut
    console.log('[发行] 桌面快捷方式：' + desktopShortcut.path + ' → ' + desktopShortcut.target)
  } catch (error) {
    if (receipt.status === 'collected') receipt.desktopShortcut = { status: 'failed', error: error.message }
    else {
      receipt.status = 'failed'
      receipt.error = error.message
    }
    throw error
  } finally {
    writeFileSync(join(out, 'run-result.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' })
  }
}
main().catch(error => { console.error('[发行] ' + error.message); process.exitCode = 1 })
