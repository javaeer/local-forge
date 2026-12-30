// 首页「任务化」入口数据（单数据源）。
// 一级任务只声明精选路由 path（steps），二级分组（children）覆盖其余工序；
// 工序标题 / 图标从 formats.js 反查（其能力字段来自 Tool Registry），
// 不为任务维护第二份工序文案映射，避免与首页卡片文案漂移。
import { TOOLS } from './formats.js'

export const TASKS = [
  {
    id: 'pack',
    icon: 'bi-file-earmark-zip',
    titleKey: 'task.pack.title',
    descKey: 'task.pack.desc',
    steps: [
      '/zip-compress',
      '/archive-extract',
      '/archive-to-zip',
      '/zip-password',
    ],
    children: [
      { id: 'pack-batch', steps: ['/batch'] },
      { id: 'pack-create', steps: ['/archive-create-tar', '/archive-create-targz', '/archive-merge', '/zip-split'] },
      { id: 'pack-extract', steps: ['/zip-extract'] },
      { id: 'pack-secure', steps: ['/password-recovery', '/doc-unlock', '/archive-repair', '/share-files'] },
    ],
  },
  {
    id: 'convert',
    icon: 'bi-arrow-left-right',
    titleKey: 'task.convert.title',
    descKey: 'task.convert.desc',
    steps: [
      '/image-convert',
      '/media-convert',
      '/pdf-compress',
      '/pdf-img2pdf',
    ],
    children: [
      { id: 'convert-image', steps: ['/image-compress', '/image-view', '/image-crop', '/image-watermark', '/image-resize', '/image-idphoto', '/app-icon', '/svg-tool'] },
      { id: 'convert-media', steps: ['/media-compress', '/media-zip-to-mp3', '/video-gif', '/audio-extract', '/video-frames', '/video-clip', '/media-fetch'] },
      { id: 'convert-doc', steps: ['/pdf-preview', '/pdf-merge', '/pdf-split', '/pdf-clean-meta', '/pdf-encrypt', '/pdf-to-img', '/pdf-stamp', '/pdf-organize', '/pdf-sign', '/pdf-redact', '/pdf-impose', '/doc-convert', '/office-clean', '/office-media', '/office-slim', '/office-table'] },
      { id: 'convert-publish', steps: ['/wechat-article', '/wechat-search', '/text', '/css-reference'] },
    ],
  },
  {
    id: 'extract',
    icon: 'bi-card-text',
    titleKey: 'task.extract.title',
    descKey: 'task.extract.desc',
    steps: [
      '/ocr',
      '/hash',
      '/exif',
      '/ocr-pdf',
    ],
    children: [
      { id: 'extract-ocr', steps: ['/qr-code', '/qr-decode', '/qr-batch'] },
      { id: 'extract-verify', steps: ['/dup-files'] },
      { id: 'extract-privacy', steps: ['/video-privacy'] },
    ],
  },
  {
    id: 'knowledge',
    icon: 'bi-journal-bookmark',
    titleKey: 'task.knowledge.title',
    descKey: 'task.knowledge.desc',
    steps: [
      '/dictionary',
      '/classics',
      '/poem-meter',
      '/chants',
    ],
    children: [
      { id: 'knowledge-meter', steps: ['/ci-meter'] },
      { id: 'knowledge-grammar', steps: ['/grammar-en', '/grammar-zh', '/grammar-classical'] },
      { id: 'knowledge-tcm', steps: ['/tcmbooks'] },
      { id: 'knowledge-bencao', steps: ['/bencao'] },
    ],
  },
]

// 同一个 to 在 formats.js 中可能出现多次（如 /archive?mode=extract）。
// 取首次出现的工序作为代表，保证任务卡显示的是「多格式解压」这类主入口。
const INDEX = new Map()
for (const g of TOOLS) {
  for (const it of g.items) {
    if (!INDEX.has(it.to)) INDEX.set(it.to, it)
  }
}

// 反查工序标题 / 图标；找不到时返回 null（护栏断言 H/K 保证正常数据不会走到这里）。
export function stepInfo(path) {
  return INDEX.get(path) || null
}

// 语法工作台三个面板在任务卡里显示更清晰的子项名（不改首页卡片本身的标题）。
const STEP_TITLE_KEYS = {
  '/grammar-en': 'nav.grammarEn',
  '/grammar-zh': 'nav.grammarZh',
  '/grammar-classical': 'nav.grammarClassical',
}

// 路由 steps -> 可渲染的工序信息（保留 to，附 titleKey / icon）。
export function taskSteps(paths) {
  return (paths || []).map((to) => {
    const info = INDEX.get(to) || { title: to, icon: 'bi-arrow-right-circle' }
    return { to, ...info, titleKey: STEP_TITLE_KEYS[to] || info.titleKey }
  })
}

// 二级分组 -> 可渲染数据（标题走 i18n key，工序与一级同构）。
export function taskChildren(task) {
  return (task.children || []).map((c) => ({
    id: c.id,
    titleKey: `task.child.${c.id}.title`,
    steps: taskSteps(c.steps),
  }))
}

// 工序完整清单（一级 + 二级，去重）：供护栏/自检确认 55 张卡全部覆盖。
export function allTaskPaths() {
  const set = new Set()
  for (const t of TASKS) {
    for (const p of t.steps) set.add(p)
    for (const c of t.children || []) for (const p of c.steps) set.add(p)
  }
  return [...set]
}
