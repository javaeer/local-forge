// 首页「离线内核」与 Service Worker 分组的契约测试。
// 新增离线资源时最容易漏两处之一：面板清单没加 id，或 SW 没把它列入 CORE_GROUPS；
// 更早还踩过「预缓存进 CORE_CACHE、离线读取却只查 ASSET_CACHE」的假离线。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'
import { CORE_GROUPS_META, CORE_GROUP_IDS } from '../../src/lib/offline.js'
import { t, locale } from '../../src/lib/i18n.js'
import { shellSignature } from '../../src/lib/sw-signature.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const sw = readFileSync(join(ROOT, 'public/sw.js'), 'utf8')

test('离线内核：面板清单 id 唯一且与 SW 分组一一对应', () => {
  assert.equal(new Set(CORE_GROUP_IDS).size, CORE_GROUPS_META.length)
  assert.equal(CORE_GROUP_IDS.length, 12)
  for (const id of CORE_GROUP_IDS) {
    const key = id.replace(/[-/]/g, '\\$&')
    assert.match(sw, new RegExp(`['"]?${key}['"]?\\s*:`), `sw.js 缺少分组 ${id}`)
  }
})

test('离线内核：三组离线数据包元信息完整', () => {
  const data = CORE_GROUPS_META.filter((g) => ['classics', 'classics-full', 'tcm'].includes(g.id))
  assert.equal(data.length, 3)
  for (const g of data) {
    assert.ok(g.labelKey && g.mb > 0, `${g.id} 缺少展示文案或体积`)
  }
})

test('离线内核：分组文案走 i18n key，五语齐全且元数据无硬编码中文', () => {
  const LANGS = ['zh-CN', 'en', 'ja-JP', 'ko-KR', 'es-ES']
  for (const loc of LANGS) {
    locale.value = loc
    const missing = CORE_GROUPS_META.map((g) => g.labelKey).filter((k) => t(k) === k)
    assert.deepEqual(missing, [], `语言 ${loc} 缺内核文案：${missing.join(', ')}`)
    assert.notEqual(t('offline.sizeAbout', { size: '1 MB' }), 'offline.sizeAbout', `语言 ${loc} 缺体积模板`)
  }
  locale.value = 'zh-CN'
  assert.match(t('offline.sizeAbout', { size: '5.5 MB' }), /5\.5 MB/)
  const src = readFileSync(join(ROOT, 'src/lib/offline.js'), 'utf8')
  const metaBlock = src.slice(src.indexOf('export const CORE_GROUPS_META'), src.indexOf('export const CORE_GROUP_IDS'))
  assert.ok(metaBlock.length > 0, '未找到 CORE_GROUPS_META 定义')
  assert.ok(!/[\u4e00-\u9fff]/.test(metaBlock.replace(/\/\/.*$/gm, '')), '分组元数据不得再硬编码中文')
})

test('离线内核：诗文 / 中医快照的索引与分片都已登记', () => {
  for (const url of [
    '/classics/rhyme.json.gz',
    '/classics/citunes.json.gz',
    '/classics/poems.json.gz',
    '/classics/full-index.json.gz',
    '/tcm/tcmchants.json.gz',
    '/tcm/bencao-index.json.gz',
    '/tcm/bencao.json.gz',
    '/tcm/full-index.json.gz',
  ]) {
    assert.ok(sw.includes(url), `sw.js 缺少 ${url}`)
  }
  // 分片数量与抓取脚本产物一致：诗文 46 片、方书 17 片
  assert.match(sw, /CLASSICS_SHARDS[\s\S]{0,120}length: 46/)
  assert.match(sw, /TCM_SHARDS[\s\S]{0,120}length: 17/)
})

test('离线内核：非 WASM 资源依次查 CORE_CACHE → SHELL_CACHE → ASSET_CACHE', () => {
  const coreIdx = sw.indexOf('const coreHit = await (await caches.open(CORE_CACHE)).match(req)')
  const shellIdx = sw.indexOf('const shellHit = await (await caches.open(shell)).match(req)', coreIdx)
  const assetIdx = sw.indexOf('const cache = await caches.open(assets)', shellIdx)
  assert.ok(coreIdx > 0, '静态资源分支未查询 CORE_CACHE')
  assert.ok(shellIdx > coreIdx, 'CORE_CACHE 必须优先于 SHELL_CACHE')
  assert.ok(assetIdx > shellIdx, 'SHELL_CACHE 必须优先于 ASSET_CACHE')
})

test('离线内核：零内核路由无死路径，预缓存失败如实上报', () => {
  assert.ok(sw.includes("'/chants'"), 'OFFLINE_NATIVE_TOOLS 缺少 /chants')
  assert.ok(!sw.includes("'/tcmchants'"), 'OFFLINE_NATIVE_TOOLS 残留死路径 /tcmchants')
  assert.ok(sw.includes('failed.push({ url, reason:'), 'precacheCores 必须记录失败原因而非静默吞错')
})

test('离线外壳：构建期全清单内容签名预缓存，且空闲重启后能确定性恢复缓存名', () => {
  const cfg = readFileSync(join(ROOT, 'vite.config.js'), 'utf8')
  const swSig = readFileSync(join(ROOT, 'src/lib/sw-signature.js'), 'utf8')
  assert.ok(cfg.includes('sw-shell.json'), '构建插件必须输出 sw-shell.json')
  assert.ok(cfg.includes('shellSignature(files)'), '构建期必须注入全清单签名')
  assert.ok(cfg.includes('dist/sw.js'), '构建期必须把签名写入 dist/sw.js')
  assert.ok(sw.includes("fetch('/sw-shell.json'"), 'SW install 必须读取 chunk 清单')
  assert.ok(sw.includes("const BUILD_SIG = 'LF_BUILD_SIG_PENDING'"), 'SW 必须保留构建期签名占位符')
  assert.ok(sw.includes('resolveCaches()'), 'fetch/activate 必须调用 resolveCaches 恢复缓存名')
  assert.ok(sw.includes('function shellSignature(list)'), 'SW 必须内嵌全清单签名算法')
  assert.ok(sw.includes('k.name || String(k)'), 'caches.keys() 返回 Cache 对象，必须取 .name')
  assert.ok(!sw.includes('shell.length +'), '禁止沿用按首文件名与数量拼装的碰撞签名')
  assert.ok(swSig.includes('2166136261'), '签名算法必须使用 FNV-1a 与 DJB2 双哈希')
})

test('离线签名：对整个 chunk 清单敏感，修改任意中间条目都会轮换缓存', () => {
  const base = ['/assets/About-111.js', '/assets/ZipCompress-222.js', '/assets/zzz-333.css']
  const sig = shellSignature(base)
  assert.match(sig, /^[0-9a-f]{12}$/)
  assert.equal(sig, shellSignature([...base]))
  assert.notEqual(sig, shellSignature(['/assets/About-111.js', '/assets/ZipCompress-999.js', '/assets/zzz-333.css']))
  // 仅首项与数量相同不再足以产生碰撞
  assert.notEqual(shellSignature(['/assets/About-111.js', '/assets/A-1.js']), shellSignature(['/assets/About-111.js', '/assets/B-1.js']))
  // 分隔符参与哈希，避免 ['a','bc'] 与 ['ab','c'] 碰撞
  assert.notEqual(shellSignature(['a', 'bc']), shellSignature(['ab', 'c']))
})

// 模拟「install 预缓存 → SW 空闲被回收重启（模块级变量归零）→ 断网请求 chunk」的真实链路。
// 旧实现在重启后 SHELL_CACHE 退回空的 lf-v2-shell，导致 131 个 chunk 全部读不到。
test('离线外壳：SW 空闲重启后仍能命中构建期预缓存的 chunk 与导航外壳', async () => {
  const files = ['/assets/About-aaa.js', '/assets/ZipCompress-bbb.js', '/assets/app-ccc.css']
  const sig = shellSignature(files)
  const swBuilt = sw.replace("const BUILD_SIG = 'LF_BUILD_SIG_PENDING'", `const BUILD_SIG = '${sig}'`)
  assert.notEqual(swBuilt, sw, '构建期必须实际替换 BUILD_SIG')

  const store = new Map()
  const norm = (req) => new URL(typeof req === 'string' ? req : req.url, 'https://lf.test').pathname
  const makeCache = () => {
    const entries = new Map()
    return {
      async match(req) { return entries.get(norm(req)) || null },
      async put(req, res) { entries.set(norm(req), res) },
      async addAll(urls) { for (const u of urls) entries.set(norm(u), { tag: norm(u), ok: true }) },
      async keys() { return [...entries.keys()].map((url) => ({ url })) },
    }
  }
  const caches = {
    async open(name) { if (!store.has(name)) store.set(name, makeCache()); return store.get(name) },
    async keys() { return [...store.keys()].map((name) => ({ name })) },
    async delete(name) { return store.delete(name) },
  }
  const netFetch = async (u) => {
    const p = typeof u === 'string' ? u : u.url
    if (p.endsWith('/sw-shell.json')) return { ok: true, json: async () => files }
    if (p === '/' || p === '/index.html' || files.includes(p)) {
      return { ok: true, tag: p, clone() { return { ok: true, tag: p } } }
    }
    throw new Error('offline: ' + p)
  }
  const pending = []
  const drain = async () => { await Promise.all(pending.splice(0)) }
  const boot = () => {
    const listeners = {}
    const sandbox = {
      self: {
        location: { origin: 'https://lf.test' },
        addEventListener: (t, fn) => { listeners[t] = (e) => fn({ ...e, waitUntil: (p) => { pending.push(p); return p } }) },
        skipWaiting() {}, clients: { claim() {} },
      },
      caches,
      fetch: netFetch,
      URL,
      Response: { error: () => ({ tag: '__error__' }) },
      Promise, Map, Set, Number, String, Array, Object, Math, console,
    }
    vm.runInNewContext(swBuilt, sandbox)
    return listeners
  }

  const first = boot()
  first.install({})
  await drain()
  first.activate({})
  await drain()
  assert.ok(store.has('lf-v2-shell-' + sig), 'install 必须写入签名壳缓存')
  assert.ok(!store.has('lf-v2-shell'), '不应留下无签名的空壳缓存')

  // 重启：重新求值整个 SW 脚本，模块级 SHELL_CACHE 回到默认值
  const restarted = boot()
  const offlineGet = async (url, mode = 'cors') => {
    let pending
    restarted.fetch({ request: { method: 'GET', url, mode }, respondWith: (p) => { pending = p } })
    return pending
  }
  const chunk = await offlineGet('https://lf.test' + files[1])
  assert.equal(chunk.tag, files[1], '重启后断网必须命中预缓存 chunk，而不是空缓存')
  const nav = await offlineGet('https://lf.test/never-opened-route', 'navigate')
  assert.equal(nav.tag, '/index.html', '重启后断网导航必须回退预缓存外壳')
})
