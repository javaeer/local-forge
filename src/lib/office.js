// Office（docx / xlsx / pptx）自定义属性清理与媒体提取 —— 纯模块，只用 fflate，Node 可单测。
//
// 设计要点：
//   1) 安全上限：解压前用 fflate 的 filter 校验条目数 / 单条原始大小 / 总量，
//      超限直接抛 officeTooLarge，避免 zip 炸弹把内存打满；
//   2) 置空不删除：删 docProps/core.xml 会让 _rels/.rels 悬空、Word 提示可读内容修复，
//      因此保留三张 XML，只把已知标签的文本节点置空；
//   3) 产物写回 zip 时其余条目字节原样保留（不改 [Content_Types].xml 与关系文件）。
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'

export const OFFICE_LIMITS = {
  maxEntries: 5000,
  maxEntryBytes: 80 * 1024 * 1024,
  maxTotalBytes: 250 * 1024 * 1024,
}

const CORE_TAGS = [
  'dc:title', 'dc:subject', 'dc:creator', 'cp:keywords', 'dc:description',
  'cp:lastModifiedBy', 'cp:category', 'cp:contentStatus', 'dcterms:created', 'dcterms:modified',
]
const APP_TAGS = ['Company', 'Manager', 'Template', 'Application', 'AppVersion', 'HyperlinkBase']
const MEDIA_SKIP_EXT = new Set(['emf', 'wmf', 'tif', 'tiff'])

function fail(code, message) {
  const e = new Error(message || code)
  e.code = code
  return e
}

function toU8(input) {
  if (input instanceof Uint8Array) return input
  if (input instanceof ArrayBuffer) return new Uint8Array(input)
  return new Uint8Array(input)
}

// 读取 zip：先按上限校验再解压；跳过路径穿越与目录条目。
export function readOfficeZip(input) {
  const data = toU8(input)
  let count = 0
  let total = 0
  const skippedNames = []
  let entries
  try {
    entries = unzipSync(data, {
      filter: (f) => {
        const name = String(f.name || '')
        // 目录条目与路径穿越一律跳过（产物只在内存里，不落盘）
        if (name.endsWith('/') || name.includes('..') || name.startsWith('/') || name.startsWith('\\')) {
          skippedNames.push(name)
          return false
        }
        count += 1
        if (count > OFFICE_LIMITS.maxEntries) throw fail('officeTooLarge', '压缩包条目数超过上限')
        if (f.originalSize > OFFICE_LIMITS.maxEntryBytes) throw fail('officeTooLarge', '压缩包内单个文件过大')
        total += f.originalSize
        if (total > OFFICE_LIMITS.maxTotalBytes) throw fail('officeTooLarge', '压缩包解压总量超过上限')
        return true
      },
    })
  } catch (e) {
    if (e && (e.code === 'officeTooLarge' || e.code === 'officeBadZip')) throw e
    if (e && typeof e.code === 'string' && e.code.startsWith('office')) throw e
    throw fail('officeBadZip', '不是有效的 Office 文档（ZIP 结构损坏或被截断）')
  }
  return { entries, skipped: skippedNames }
}

function detectKind(entries) {
  const has = (k) => Object.prototype.hasOwnProperty.call(entries, k)
  if (has('word/document.xml')) return 'docx'
  if (has('xl/workbook.xml')) return 'xlsx'
  if (has('ppt/presentation.xml')) return 'pptx'
  return 'unknown'
}

function readDocProps(entries) {
  const read = (k) => (entries[k] ? strFromU8(entries[k]) : '')
  return {
    core: read('docProps/core.xml'),
    app: read('docProps/app.xml'),
    custom: read('docProps/custom.xml'),
  }
}

function pickTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`))
  return m ? m[1].trim() : ''
}

// 读取 Office 文档概况（类型 / 条目数 / 元数据摘要），供 UI 展示「将清除的项目」。
export function inspectOffice(input) {
  const { entries } = readOfficeZip(input)
  const props = readDocProps(entries)
  const meta = {
    title: pickTag(props.core, 'dc:title'),
    creator: pickTag(props.core, 'dc:creator'),
    lastModifiedBy: pickTag(props.core, 'cp:lastModifiedBy'),
    description: pickTag(props.core, 'dc:description'),
    keywords: pickTag(props.core, 'cp:keywords'),
    subject: pickTag(props.core, 'dc:subject'),
    category: pickTag(props.core, 'cp:category'),
    company: pickTag(props.app, 'Company'),
    manager: pickTag(props.app, 'Manager'),
    template: pickTag(props.app, 'Template'),
    customCount: (props.custom.match(/<property\b/g) || []).length,
  }
  return {
    kind: detectKind(entries),
    entries: Object.keys(entries).length,
    hasCore: !!props.core,
    hasApp: !!props.app,
    hasCustom: !!props.custom,
    meta,
  }
}

// 把 XML 中已知标签的文本节点置空（保留标签与属性，保持结构合法）。
function blankTags(xml, tags) {
  let out = xml
  let changed = 0
  for (const tag of tags) {
    const re = new RegExp(`<(${tag})(\\s[^>]*)?>[\\s\\S]*?<\\/${tag}>`, 'g')
    out = out.replace(re, (m, t, attrs) => {
      if (/^<[^>]*\/>$/.test(m)) return m // 已为空标签
      changed += 1
      return `<${t}${attrs || ''}/>`
    })
  }
  return { xml: out, changed }
}

// 删除 custom.xml 里全部 <property ...>...</property> 自定义属性，保留根与命名空间。
function blankCustomProps(xml) {
  let removed = 0
  const out = xml.replace(/<property\b[\s\S]*?<\/property>/g, () => { removed += 1; return '' })
  return { xml: out, removed }
}

// 清理 Office 元数据：core.xml / app.xml 文本置空，custom.xml 自定义属性清空，其余条目原样。
export function cleanOfficeZip(input) {
  const { entries, skipped } = readOfficeZip(input)
  const kind = detectKind(entries)
  const report = { kind, core: false, app: false, custom: 0, entries: Object.keys(entries).length }

  if (entries['docProps/core.xml']) {
    const r = blankTags(strFromU8(entries['docProps/core.xml']), CORE_TAGS)
    entries['docProps/core.xml'] = strToU8(r.xml)
    report.core = true
  }
  if (entries['docProps/app.xml']) {
    const r = blankTags(strFromU8(entries['docProps/app.xml']), APP_TAGS)
    entries['docProps/app.xml'] = strToU8(r.xml)
    report.app = true
  }
  if (entries['docProps/custom.xml']) {
    const r = blankCustomProps(strFromU8(entries['docProps/custom.xml']))
    entries['docProps/custom.xml'] = strToU8(r.xml)
    report.custom = r.removed
  }

  const bytes = zipSync(entries, { level: 6, mtime: new Date() })
  return { bytes, report, skipped }
}

// 提取内嵌媒体：word|x|ppt/media/*；浏览器难以预览的 emf/wmf/tiff 记入 skipped。
export function extractOfficeMedia(input) {
  const { entries, skipped } = readOfficeZip(input)
  const files = []
  const skippedMedia = []
  const used = new Set()
  for (const name of Object.keys(entries).sort()) {
    const m = name.match(/^(word|xl|ppt)\/media\/(.+)$/)
    if (!m) continue
    const base = m[2]
    const ext = (base.split('.').pop() || '').toLowerCase()
    if (MEDIA_SKIP_EXT.has(ext)) {
      skippedMedia.push({ name: base, reason: 'unsupported-preview' })
      continue
    }
    let flat = `${m[1]}_media_${base.replace(/\//g, '_')}`
    let n = 1
    while (used.has(flat)) flat = `${m[1]}_media_${n++}_${base.replace(/\//g, '_')}`
    used.add(flat)
    files.push({ name: flat, path: name, bytes: entries[name] })
  }
  return { kind: detectKind(entries), files, skipped: [...skippedMedia, ...skipped.map((name) => ({ name, reason: 'invalid-path' }))] }
}

// 把提取出的媒体打包为 ZIP（扁平结构）。
export function packOfficeMedia(files) {
  const map = {}
  for (const f of files) map[f.name] = f.bytes
  return zipSync(map, { level: 6, mtime: new Date() })
}

// ---------- M2/A2：内嵌图片瘦身（纯 zip 级替换，Node 可测） ----------
// replacements: { [zipPath]: Uint8Array }，只允许替换 word|xl|ppt/media/* 下已存在的条目；
// 新字节不得更大（更大则忽略）；其余条目字节原样保留。图片编码在 office-slim.js（浏览器层）。
export function slimOfficeZip(input, replacements = {}) {
  const { entries, skipped } = readOfficeZip(input)
  const changed = []
  const skippedMedia = []
  for (const name of Object.keys(replacements)) {
    const next = replacements[name]
    if (!/^(word|xl|ppt)\/media\//.test(name)) throw fail('officeBadTarget', '只允许替换 media 目录下的条目')
    if (!Object.prototype.hasOwnProperty.call(entries, name)) {
      skippedMedia.push({ name, reason: 'missing' })
      continue
    }
    const before = entries[name].length
    if (!next || next.length === 0 || next.length >= before) {
      skippedMedia.push({ name, reason: 'not-smaller' })
      continue
    }
    entries[name] = next
    changed.push({ name, before, after: next.length })
  }
  const bytes = zipSync(entries, { level: 6, mtime: new Date() })
  return {
    bytes,
    changed,
    skipped: [...skippedMedia, ...skipped.map((name) => ({ name, reason: 'invalid-path' }))],
  }
}

// ---------- M3/A4：删除 docx 批注（限缩版：仅批注，不改正文与修订标记） ----------
// 第一版仅 .docx：删除 comments*/people 部件与正文批注锚点，并清理 rels / Content_Types 引用；
// 不动任何正文文本、w:ins / w:del / w:rPrChange 等修订标记，不重排 xml 属性（正则精确移除）。
const DOC_PART_RE = /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/i
const OTHER_COMMENT_RE = /^(?:xl\/(?:comments[^/]*\.xml|threadedComments\/)|ppt\/(?:comments[^/]*\.xml|commentAuthors\.xml))/i
const COMMENT_BASENAME_RE = /^(?:comments[^/]*\.xml|people\.xml)$/i

function isCommentPart(name) {
  const n = name.toLowerCase()
  if (!n.startsWith('word/')) return false
  const rest = n.slice(5)
  if (rest.startsWith('_rels/')) {
    const b = rest.slice(6)
    return /^comments[^/]*\.xml\.rels$/.test(b) || b === 'people.xml.rels'
  }
  return /^comments[^/]*\.xml$/.test(rest) || rest === 'people.xml'
}

function stripCommentMarkers(xml) {
  let markers = 0
  // 含 commentReference 的整个 <w:r> run 整段删除（只删引用会留下空 run）
  let out = xml.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (m) => {
    if (/<w:commentReference\b/.test(m)) { markers += 1; return '' }
    return m
  })
  // commentRangeStart / End：自闭合与成对形式都删
  for (const tag of ['commentRangeStart', 'commentRangeEnd']) {
    const re = new RegExp(`<w:${tag}\\b[^>]*/>|<w:${tag}\\b[^>]*>[\\s\\S]*?<\\/w:${tag}>`, 'g')
    out = out.replace(re, () => { markers += 1; return '' })
  }
  return { xml: out, markers }
}

function pruneCommentRels(xml) {
  let removed = 0
  const out = xml.replace(/<Relationship\b[^>]*\/>/g, (m) => {
    const t = /Target="([^"]*)"/.exec(m)
    if (!t || !COMMENT_BASENAME_RE.test(t[1].split('/').pop())) return m
    removed += 1
    return ''
  })
  return { xml: out, removed }
}

function pruneCommentOverrides(xml) {
  let removed = 0
  const out = xml.replace(/<Override\b[^>]*\/>/g, (m) => {
    const p = /PartName="([^"]*)"/.exec(m)
    if (!p || !COMMENT_BASENAME_RE.test(p[1].split('/').pop())) return m
    removed += 1
    return ''
  })
  return { xml: out, removed }
}

// 删除 docx 批注部件与批注锚点；无批注时原样返回（幂等）；xlsx/pptx 检测到批注只记 skipped 不改字节。
export function stripOfficeComments(input) {
  const data = toU8(input)
  const { entries } = readOfficeZip(data)
  const kind = detectKind(entries)
  const names = Object.keys(entries)
  const empty = { parts: [], markers: 0, comments: 0 }
  if (kind !== 'docx') {
    const skipped = names.filter((n) => OTHER_COMMENT_RE.test(n)).map((name) => ({ name, reason: 'only-docx' }))
    return { bytes: data, kind, unchanged: true, removed: empty, skipped }
  }
  const parts = names.filter(isCommentPart).sort()
  if (!parts.length) return { bytes: data, kind, unchanged: true, removed: empty, skipped: [] }

  const comments = entries['word/comments.xml']
    ? (strFromU8(entries['word/comments.xml']).match(/<w:comment\b/g) || []).length
    : 0

  let markers = 0
  for (const name of names) {
    if (!DOC_PART_RE.test(name)) continue
    const r = stripCommentMarkers(strFromU8(entries[name]))
    if (r.markers) {
      entries[name] = strToU8(r.xml)
      markers += r.markers
    }
  }
  for (const p of parts) delete entries[p]
  for (const name of Object.keys(entries)) {
    if (/^word\/_rels\/[^/]+\.rels$/i.test(name)) {
      const r = pruneCommentRels(strFromU8(entries[name]))
      if (r.removed) entries[name] = strToU8(r.xml)
    }
  }
  if (entries['[Content_Types].xml']) {
    const r = pruneCommentOverrides(strFromU8(entries['[Content_Types].xml']))
    if (r.removed) entries['[Content_Types].xml'] = strToU8(r.xml)
  }
  const bytes = zipSync(entries, { level: 6, mtime: new Date() })
  return { bytes, kind, unchanged: false, removed: { parts, markers, comments }, skipped: [] }
}
