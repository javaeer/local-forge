#!/usr/bin/env node
// 并发准备构建/开发所需离线数据（替代 predev/prebuild 里 8 个串行 `&&` 联网脚本）。
//
// 之前 8 个 fetch 脚本串行执行，首装要等最慢的环节全部跑完；这里并行执行并在结束后
// 统一汇总耗时，任一失败才非零退出（与原先 `&&` 链的失败行为一致）。
//
// 用法：
//   node scripts/prepare-data.mjs              # 并行准备（幂等，已有数据会跳过）
//   LF_SKIP_PREFETCH=1 node scripts/prepare-data.mjs   # 跳过全部联网准备（离线构建/CI 缓存命中时）
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const NODE = process.execPath

const TASKS = [
  { name: 'wasm', script: 'scripts/fetch-wasm.mjs', args: [] },
  { name: 'dict', script: 'scripts/fetch-dict.mjs', args: ['--if-missing'] },
  { name: 'classics', script: 'scripts/fetch-classics.mjs', args: ['--if-missing'] },
  { name: 'citunes', script: 'scripts/fetch-citunes.mjs', args: ['--if-missing'] },
  { name: 'poems', script: 'scripts/fetch-poems.mjs', args: ['--if-missing'] },
  { name: 'tcmchants', script: 'scripts/fetch-tcmchants.mjs', args: ['--if-missing'] },
  { name: 'bencao', script: 'scripts/fetch-bencao.mjs', args: ['--if-missing'] },
  { name: 'tcmbooks', script: 'scripts/fetch-tcmbooks.mjs', args: ['--if-missing'] },
]

if (process.env.LF_SKIP_PREFETCH === '1' || process.argv.includes('--skip')) {
  console.log('[prepare-data] LF_SKIP_PREFETCH=1，跳过离线数据准备')
  process.exit(0)
}

function run(task) {
  const started = Date.now()
  return new Promise((resolve) => {
    const scriptPath = join(ROOT, task.script)
    if (!existsSync(scriptPath)) {
      resolve({ task, code: -1, ms: 0, tail: `脚本不存在：${task.script}` })
      return
    }
    const child = spawn(NODE, [scriptPath, ...task.args], { cwd: ROOT })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { out += d })
    child.on('exit', (code) => {
      const tail = out.trim().split('\n').slice(-6).join('\n')
      resolve({ task, code: code ?? -1, ms: Date.now() - started, tail })
    })
    child.on('error', (e) => resolve({ task, code: -1, ms: Date.now() - started, tail: String(e.message || e) }))
  })
}

const started = Date.now()
console.log(`[prepare-data] 并行准备 ${TASKS.length} 组离线数据…`)
const results = await Promise.all(TASKS.map(run))
const bad = results.filter((r) => r.code !== 0)
for (const r of results) {
  const flag = r.code === 0 ? '✓' : '✗'
  console.log(`[prepare-data] ${flag} ${r.task.name} (${(r.ms / 1000).toFixed(1)}s)`)
}
if (bad.length) {
  for (const r of bad) {
    console.error(`\n[prepare-data] ✗ ${r.task.name} 失败（exit ${r.code}）：\n${r.tail}`)
  }
  console.error(`[prepare-data] 共 ${bad.length}/${TASKS.length} 组失败`)
  process.exit(bad[0].code || 1)
}
console.log(`[prepare-data] 完成，共耗时 ${((Date.now() - started) / 1000).toFixed(1)}s（可设 LF_SKIP_PREFETCH=1 跳过）`)
