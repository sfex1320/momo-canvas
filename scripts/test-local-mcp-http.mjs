// 独立编译纯 Rust 协议测试，不启动桌面应用，不新增依赖。
import { readdirSync, statSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const deps = join(root, 'src-tauri', 'target', 'debug', 'deps')
const jsonLib = readdirSync(deps).filter(n => /^libserde_json-.*\.rlib$/.test(n))
  .map(n => join(deps, n)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
if (!jsonLib) throw new Error('缺少现有 serde_json 编译依赖，请先运行 cargo check')
const work = mkdtempSync(join(tmpdir(), 'momo-local-mcp-test-'))
try {
  const executable = join(work, process.platform === 'win32' ? 'http-tests.exe' : 'http-tests')
  const compile = spawnSync('rustc', ['--edition=2021', '--test', join(root, 'scripts', 'local-mcp-http-tests.rs'),
    '--extern', `serde_json=${jsonLib}`, '-L', `dependency=${deps}`, '-o', executable], { encoding: 'utf8' })
  if (compile.status !== 0) throw new Error(compile.stderr || compile.error?.message || '测试编译失败')
  const run = spawnSync(executable, [...process.argv.slice(2), '--test-threads=1', '--nocapture'], { encoding: 'utf8', timeout: 90_000 })
  process.stdout.write(run.stdout || '')
  process.stderr.write(run.stderr || '')
  if (run.status !== 0) process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
