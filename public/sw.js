/*
 * LocalForge Service Worker —— 让"纯本地/离线"成为可感知的产品能力。
 *
 * 策略总览：
 *  - 导航请求（HTML）：network-first，失败回退缓存 /index.html（SPA 单页应用）
 *  - WASM 内核（ffmpeg / tesseract / libarchive，路径含 /ffmpeg /tesseract /libarchive）：
 *      cache-first —— 带内容版本路径、几乎不变、体积大，一次缓存长期复用；
 *      同时支持页面通过 postMessage({type:'PRECACHE_CORES'}) 主动预缓存（真·离线）。
 *  - 其他同源 GET（JS/CSS/字体/图标）：stale-while-revalidate（先缓存后更新）
 *  - 非 GET / 跨源：直接放行（不缓存、不干预）
 *
 * A-3 升级点：
 *  - 新增 'PRECACHE_CORES' / 'CLEAR_CORES' / 'CORE_STATUS' 三类消息，
 *    页面可按需把指定内核拉进 CORE_CACHE，并可查询已缓存情况。
 *  - 预缓存过程通过 'PRECACHE_PROGRESS' 回传进度（已下载字节 / 总数）。
 *
 * 公众号排版（/wechat-article）说明：
 *  - wechat.js / wechat-extra.js 是零依赖纯 JS 内核，产物是懒加载 JS chunk，
 *    由上面的 stale-while-revalidate 自动缓存，首次访问后即可断网使用；
 *  - 它不依赖任何 WASM 内核，因此不列入 CORE_GROUPS（零内核 = 天然离线），
 *    'CORE_STATUS' 响应里以 offlineNative 字段显式声明这一事实。
 */
// 注：壳资源与构建产物 chunk 按 sw-shell.json 全清单内容签名重新拉取；
// vite.config.js 的 closeBundle 会把签名注入下方 BUILD_SIG，使 dist/sw.js 随构建变化自动触发安装，
// 无需升级 VERSION（升级会连带清掉已缓存的内核）。
// SW 空闲约 30 秒会被浏览器回收重启，模块级变量会重置为默认值；
// 因此缓存名绝不能只在 install 中赋值，必须能由 BUILD_SIG 或现存签名缓存确定性恢复。
const VERSION = 'lf-v2'
const BUILD_SIG = 'LF_BUILD_SIG_PENDING' // 构建期由 vite.config.js 替换为全清单哈希
const SIG_PENDING = 'LF_BUILD_SIG_PENDING'
let SHELL_CACHE = VERSION + '-shell'
let ASSET_CACHE = VERSION + '-assets'
const CORE_CACHE = VERSION + '-cores'

// 与 src/lib/sw-signature.js 保持一致（SW 为独立脚本，不参与打包）
function shellSignature(list) {
  const items = Array.isArray(list) ? list : []
  let djb = 5381
  let fnv = 2166136261
  for (const item of items) {
    const s = String(item)
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      djb = ((djb << 5) + djb + c) >>> 0
      fnv ^= c
      fnv = Math.imul(fnv, 16777619) >>> 0
    }
    djb = ((djb << 5) + djb + 124) >>> 0
    fnv = Math.imul(fnv ^ 124, 16777619) >>> 0
  }
  return (djb.toString(16).padStart(8, '0') + fnv.toString(16).padStart(8, '0')).slice(0, 12)
}

function cacheNames(sig) {
  return { shell: VERSION + '-shell-' + sig, assets: VERSION + '-assets-' + sig }
}

// 空闲重启 / 非 install 路径下解析真实缓存名：
// 1) 已注入构建签名 → 直接使用，与 install 写入的键完全一致；
// 2) 未注入（dev / 旧部署）→ 沿用 install 设定的签名键，或动态发现现存签名缓存。
async function resolveCaches() {
  if (BUILD_SIG !== SIG_PENDING) {
    const names = cacheNames(BUILD_SIG)
    SHELL_CACHE = names.shell
    ASSET_CACHE = names.assets
    return names
  }
  if (SHELL_CACHE !== VERSION + '-shell') return { shell: SHELL_CACHE, assets: ASSET_CACHE }
  const keys = await caches.keys()
  // CacheStorage.keys() 返回 Cache 对象，必须取 .name（兼容字符串以便测试桩）
  const shells = keys.map((k) => k.name || String(k)).filter((k) => k.startsWith(VERSION + '-shell-')).sort()
  if (shells.length) {
    const sig = shells[shells.length - 1].slice((VERSION + '-shell-').length)
    const names = cacheNames(sig)
    SHELL_CACHE = names.shell
    ASSET_CACHE = names.assets
    return names
  }
  return { shell: SHELL_CACHE, assets: ASSET_CACHE }
}

const CORE_URL_RE = /\/(ffmpeg|ffmpeg-st|tesseract|libarchive|pdfjs|qpdf)\//

// 零 WASM 内核依赖、首次访问后即可离线使用的工具（声明式，供 CORE_STATUS 上报）
const OFFLINE_NATIVE_TOOLS = [
  '/wechat-article',
  '/dictionary',
  '/classics',
  '/poem-meter',
  '/ci-meter',
  '/chants',
  '/bencao',
  '/tcmbooks',
]

// 预缓存：应用外壳（构建产物由运行时 stale-while-revalidate 覆盖）
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
]

// 模块化数据快照的分片清单（与 scripts/fetch-poems-full.mjs / fetch-tcmbooks.mjs 的产物一致）。
// 放在这里而不是各页面：首页「离线内核」要能一次性把这些资源纳入预缓存与状态统计。
const CLASSICS_SHARDS = Array.from({ length: 46 }, (_, i) => `/classics/full/s${i}.json.gz`)
const TCM_SHARDS = Array.from({ length: 17 }, (_, i) => `/tcm/full/s${i}.json.gz`)

// 内核清单：逻辑分组 → 需要预缓存的文件 URL。页面按 group 触发预缓存。
// 注：ffmpeg-st 属于兜底内核，默认不在"媒体"组里，单独按需（详见 lib/media.js 分级兜底）。
const CORE_GROUPS = {
  archive: ['/libarchive/libarchive.wasm', '/libarchive/worker-bundle.js', '/qpdf/qpdf.mjs', '/qpdf/qpdf.js', '/qpdf/browser.js', '/qpdf/qpdf.wasm'],
  dict: [
    '/dict/cc-cedict.txt.gz',
    '/dict/en-ipa-us.txt.gz',
    '/dict/en-ipa-uk.txt.gz',
  ],
  // ECDICT 英汉/英英双解大词库（约 77 万条，~19MB gzip）。单独成组：
  // 体积比主词库大不少，用户可按需选择是否缓存。
  // InfinityFree 单文件上限 10MB，整包 ~22MB 会被删，故预缓存登记 3 个 ≤8MB 分片；
  // 字典页按序拼接分片后一次 gunzip 还原（gzip 多 member 可拼接）。
  'dict-en': [
    '/dict/ecdict.csv.gz.part.00',
    '/dict/ecdict.csv.gz.part.01',
    '/dict/ecdict.csv.gz.part.02',
  ],
  ocr: [
    '/tesseract/worker.min.js',
    '/tesseract/tesseract-core-simd-lstm.wasm.js',
    '/tesseract/tesseract-core-simd-lstm.wasm',
    '/tesseract/tesseract-core-lstm.wasm.js',
    '/tesseract/tesseract-core-lstm.wasm',
  ],
  // OCR 语言训练数据（9 种语言，约 16MB，4.0.0_best_int 量化模型）。
  // 与识别内核分开成组：内核小、语言包相对大，用户可只缓存用得上的部分粒度。
  'ocr-lang': [
    '/tesseract/lang/eng.traineddata.gz',
    '/tesseract/lang/chi_sim.traineddata.gz',
    '/tesseract/lang/chi_tra.traineddata.gz',
    '/tesseract/lang/jpn.traineddata.gz',
    '/tesseract/lang/kor.traineddata.gz',
    '/tesseract/lang/fra.traineddata.gz',
    '/tesseract/lang/deu.traineddata.gz',
    '/tesseract/lang/spa.traineddata.gz',
    '/tesseract/lang/rus.traineddata.gz',
  ],
  // pdf.js worker：pdfworker.js 优先使用稳定路径 /pdfjs/（fetch-wasm 从 node_modules 复制），
  // 使 PDF 工具 / PDF 转 OCR 也能真正离线（带 hash 的打包资源名无法静态登记）。
  pdf: ['/pdfjs/pdf.worker.min.mjs'],
  media: ['/ffmpeg/ffmpeg-core.js', '/ffmpeg/ffmpeg-core.wasm', '/ffmpeg/ffmpeg-core.worker.js'],
  'media-st': ['/ffmpeg-st/ffmpeg-core.js', '/ffmpeg-st/ffmpeg-core.wasm'],
  // 本地 AI 人脸检测（Pro）：BlazeFace 模型 + tasks-vision WASM 运行时，均 Apache-2.0。
  mediapipe: [
    '/mediapipe/vision_bundle.mjs',
    '/mediapipe/blaze_face_short_range.tflite',
    // Emscripten loader（胶水）：FilesetResolver 必须先加载 .js 再由它取 .wasm，
    // 缺任意一个都会导致 FaceDetector 初始化失败（Detection failed）。
    '/mediapipe/vision_wasm_internal.js',
    '/mediapipe/vision_wasm_internal.wasm',
    '/mediapipe/vision_wasm_nosimd_internal.js',
    '/mediapipe/vision_wasm_nosimd_internal.wasm',
  ],

  // 离线数据包（B-4 延伸）：原本散落在各模块按需加载的 .json.gz 统一聚合到这里。
  // 页面清单在 src/lib/offline.js 的 CORE_GROUPS_META，两处 id 必须一一对应。
  // 注意：这些快照不进 Git；缺文件时 precacheCores 会跳过，CORE_STATUS 显示未就绪，
  // 正好把「构建机忘了生成/上传」暴露在首页，而不是等到下载时才报 JSON 解析错。
  classics: [
    '/classics/rhyme.json.gz',
    '/classics/citunes.json.gz',
    '/classics/poems.json.gz',
  ],
  'classics-full': ['/classics/full-index.json.gz', ...CLASSICS_SHARDS],
  tcm: [
    '/tcm/tcmchants.json.gz',
    '/tcm/bencao-index.json.gz',
    '/tcm/bencao.json.gz',
    '/tcm/full-index.json.gz',
    ...TCM_SHARDS,
  ],
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    // 构建期写入的全部 JS/CSS chunk 清单（文件名带 hash），让首次离线访问任意工具页也能加载。
    let shell = []
    try {
      const res = await fetch('/sw-shell.json', { cache: 'no-store' })
      if (res.ok) shell = await res.json()
    } catch { /* 旧构建或无清单时退化为仅外壳 */ }
    // 优先使用构建期注入的全清单签名；未注入时（dev/旧部署）按清单实时计算
    const sig = BUILD_SIG !== SIG_PENDING ? BUILD_SIG : shellSignature(shell)
    const names = cacheNames(sig)
    SHELL_CACHE = names.shell
    ASSET_CACHE = names.assets
    const cache = await caches.open(SHELL_CACHE)
    // 外壳必须成功；chunk 逐个缓存，单个失败不阻断安装
    await cache.addAll(SHELL_ASSETS)
    await Promise.all(shell.map(async (u) => {
      try {
        if (!(await cache.match(u))) {
          const res = await fetch(u, { cache: 'no-cache' })
          if (res.ok) await cache.put(u, res.clone())
        }
      } catch { /* 单个 chunk 失败由 stale-while-revalidate 兜底 */ }
    }))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    resolveCaches().then(() => caches.keys())
      .then((keys) => Promise.all(
        keys.map((k) => k.name || String(k))
          .filter((k) => {
            if (k.startsWith(VERSION + '-cores')) return false // 内核缓存跨版本保留
            if (k === SHELL_CACHE || k === ASSET_CACHE) return false
            return !k.startsWith(VERSION) || /^lf-v2-(shell|assets)-/.test(k)
          }).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  )
})

// ---- 主动预缓存内核（真·离线）----
async function precacheCores(groups, client) {
  const cache = await caches.open(CORE_CACHE)
  const urls = [...new Set(groups.flatMap((g) => CORE_GROUPS[g] || []))]
  let done = 0
  let bytes = 0
  const failed = []
  const report = (phase) => {
    if (client) client.postMessage({ type: 'PRECACHE_PROGRESS', phase, done, total: urls.length, bytes, failed })
  }
  report('start')
  for (const url of urls) {
    try {
      const hit = await cache.match(url)
      if (!hit) {
        const res = await fetch(url, { cache: 'no-cache' })
        if (!res.ok) throw new Error('HTTP ' + res.status)
        await cache.put(url, res.clone())
        bytes += Number(res.headers.get('content-length')) || 0
      } else {
        bytes += Number(hit.headers.get('content-length')) || 0
      }
    } catch (err) {
      // 单个文件失败不中断整体，但如实记录原因，不再静默吞掉
      failed.push({ url, reason: String(err && err.message ? err.message : err) })
    }
    done++
    report('progress')
  }
  report('done')
  return { done, total: urls.length, bytes, failed }
}

async function coreStatus() {
  const cache = await caches.open(CORE_CACHE)
  const groups = {}
  const cachedSet = new Set(await cache.keys().then((ks) => ks.map((k) => new URL(k.url).pathname)))
  for (const [g, urls] of Object.entries(CORE_GROUPS)) {
    let hit = 0
    for (const u of urls) if (await cache.match(u)) hit++
    groups[g] = { cached: hit, total: urls.length, ready: hit === urls.length, missing: hit === urls.length ? [] : urls.filter((u) => !cachedSet.has(u)) }
  }
  return groups
}

self.addEventListener('message', (e) => {
  const data = e.data || {}
  const client = e.source
  if (data.type === 'PRECACHE_CORES') {
    // 只跑一次：进度通过 PRECACHE_PROGRESS 回传，结束后发 PRECACHE_DONE。
    precacheCores(data.groups || [], client)
      .then((r) => client && client.postMessage({ type: 'PRECACHE_DONE', ...r }))
      .catch((err) => client && client.postMessage({ type: 'PRECACHE_DONE', error: String(err) }))
  } else if (data.type === 'CLEAR_CORES') {
    caches.delete(CORE_CACHE).then(() => client && client.postMessage({ type: 'CORES_CLEARED' }))
  } else if (data.type === 'CORE_STATUS') {
    coreStatus().then((groups) => client && client.postMessage({ type: 'CORE_STATUS', groups, offlineNative: OFFLINE_NATIVE_TOOLS }))
  } else if (data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // 跨源（如 P2P 信令 / CDN 内核）不干预

  // 1) WASM 内核：cache-first
  if (CORE_URL_RE.test(url.pathname)) {
    e.respondWith(
      caches.open(CORE_CACHE).then(async (cache) => {
        const hit = await cache.match(req)
        if (hit) return hit
        const res = await fetch(req)
        if (res.ok) cache.put(req, res.clone())
        return res
      })
    )
    return
  }

  // 2) 导航请求：network-first → 回退 index.html
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          // 顺手更新外壳（空闲重启后缓存名由 resolveCaches 恢复）
          const copy = res.clone()
          resolveCaches().then(({ shell }) => caches.open(shell).then((c) => c.put('/index.html', copy)))
          return res
        })
        .catch(async () => {
          const { shell } = await resolveCaches()
          const cache = await caches.open(shell)
          return (await cache.match('/index.html')) || (await cache.match('/')) || Response.error()
        })
    )
    return
  }

  // 3) 其他同源静态资源：依次查 CORE_CACHE（词典/数据包）、SHELL_CACHE（构建期预缓存的全部 chunk）、
  //    ASSET_CACHE（运行时 stale-while-revalidate）。
  //    三查缺一不可：否则预缓存的数据包或从未打开过的工具页 chunk 在断网时会读不到。
  e.respondWith(
    (async () => {
      const coreHit = await (await caches.open(CORE_CACHE)).match(req)
      if (coreHit) return coreHit

      const { shell, assets } = await resolveCaches()
      const shellHit = await (await caches.open(shell)).match(req)
      if (shellHit) return shellHit

      const cache = await caches.open(assets)
      const hit = await cache.match(req)
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone())
          return res
        })
        .catch(() => hit) // 离线时回退缓存
      return hit || network
    })()
  )
})
