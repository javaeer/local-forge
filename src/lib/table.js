// 表格互转内核（M2/A3）：CSV / TSV / JSON 互转 + xlsx 只读（零新依赖，只用 fflate + 正则解析）。
// 纯模块：入参/出参均为字符串或 Uint8Array，Node 可直接单测。
// 边界：只支持 .xlsx（zip 结构）；.xls 二进制明确拒绝；xlsx 写出不做；
// 不保留样式/公式/合并单元格（合并格取左上值）；日期仅识别内置日期格式（numFmtId 14–22、45–47）。
import { unzipSync, strFromU8 } from 'fflate'

export const TABLE_LIMITS = {
  maxBytes: 20 * 1024 * 1024,
  maxEntries: 5000,
  maxEntryBytes: 100 * 1024 * 1024,
  maxCells: 500000,
}

function fail(code, message) {
  const e = new Error(message || code)
  e.code = code
  return e
}

const DATE_FMT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

export function decodeXml(s) {
  return String(s).replace(/&(#x?[0-9a-fA-F]+|lt|gt|amp|quot|apos);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      try { return String.fromCodePoint(cp) } catch { return m }
    }
    return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e] || m
  })
}

/* ---------------- 分隔文本（CSV / TSV） ---------------- */

export function sniffDelimiter(input) {
  const text = String(input ?? '').replace(/^\uFEFF/, '')
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || ''
  const counts = { ',': 0, ';': 0, '\t': 0 }
  let inQ = false
  for (const ch of firstLine) {
    if (ch === '"') inQ = !inQ
    else if (!inQ && Object.prototype.hasOwnProperty.call(counts, ch)) counts[ch] += 1
  }
  let best = ','
  for (const d of [',', ';', '\t']) if (counts[d] > counts[best]) best = d
  return best
}

export function parseDelimited(input, delim) {
  const text = String(input ?? '').replace(/^\uFEFF/, '')
  const d = delim || sniffDelimiter(text)
  const rows = []
  let row = []
  let cell = ''
  let inQ = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1 } else inQ = false
      } else cell += ch
    } else if (ch === '"') {
      inQ = true
    } else if (ch === d) {
      row.push(cell); cell = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1
      row.push(cell); cell = ''
      rows.push(row); row = []
    } else cell += ch
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row) }
  return rows
}

function escCell(v, d) {
  const s = v == null ? '' : String(v)
  if (s.includes('"') || s.includes(d) || /[\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

export function toDelimited(rows, delim = ',') {
  const body = (rows || []).map((r) => (r || []).map((c) => escCell(c, delim)).join(delim)).join('\r\n')
  return body ? body + '\r\n' : ''
}

/* ---------------- JSON ---------------- */

export function rowsToJson(rows) {
  const [header = [], ...data] = rows || []
  const keys = header.map((h, i) => String(h ?? '').trim() || `column_${i + 1}`)
  const used = new Set()
  const uniqKeys = keys.map((k) => {
    let key = k
    while (used.has(key)) key += '_'
    used.add(key)
    return key
  })
  const out = data
    .filter((r) => (r || []).some((c) => String(c ?? '').trim() !== ''))
    .map((r) => {
      const obj = {}
      uniqKeys.forEach((k, i) => { obj[k] = r && r[i] != null ? r[i] : '' })
      return obj
    })
  return JSON.stringify(out, null, 2)
}

export function jsonToRows(input) {
  let data
  try {
    data = JSON.parse(String(input ?? '').replace(/^\uFEFF/, ''))
  } catch {
    throw fail('tableBadJson', 'JSON 解析失败')
  }
  if (!Array.isArray(data)) throw fail('tableBadJson', '仅支持 JSON 数组')
  if (!data.length) return []
  if (data.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
    const keys = []
    for (const o of data) for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k)
    const cellText = (v) => {
      if (v == null) return ''
      if (typeof v === 'object') return JSON.stringify(v)
      return String(v)
    }
    return [keys, ...data.map((o) => keys.map((k) => cellText(o[k])))]
  }
  if (data.every((x) => Array.isArray(x))) {
    return data.map((r) => r.map((v) => {
      if (v == null) return ''
      if (typeof v === 'object') return JSON.stringify(v)
      return String(v)
    }))
  }
  throw fail('tableBadJson', '仅支持对象数组或二维数组')
}

/* ---------------- xlsx 只读 ---------------- */

function colToIndex(letters) {
  let n = 0
  for (const ch of String(letters).toUpperCase()) {
    const c = ch.charCodeAt(0)
    if (c < 65 || c > 90) return -1
    n = n * 26 + (c - 64)
  }
  return n - 1
}

function serialToDate(serial) {
  const days = Math.floor(serial)
  const frac = serial - days
  // Excel 1900 闰年 bug：serial >= 60 以 1899-12-30 为基准，< 60 以 1899-12-31 为基准
  const base = days < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30)
  const d = new Date(base + days * 86400000 + Math.round(frac * 86400000))
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

function sharedStringsOf(xml) {
  if (!xml) return []
  const out = []
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g
  let m
  while ((m = siRe.exec(xml))) {
    const inner = m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
    let text = ''
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g
    let tm
    while ((tm = tRe.exec(inner))) text += tm[1] != null ? decodeXml(tm[1]) : ''
    out.push(text)
  }
  return out
}

function stylesOf(xml) {
  if (!xml) return []
  const block = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)
  if (!block) return []
  const ids = []
  const xfRe = /<xf\b[^>]*\/?>/g
  let m
  while ((m = xfRe.exec(block[1]))) {
    const id = m[0].match(/\bnumFmtId="(\d+)"/)
    ids.push(id ? Number(id[1]) : 0)
  }
  return ids
}

function sheetListOf(workbookXml, relsXml) {
  const rels = {}
  const relRe = /<Relationship\b[^>]*\/?>/g
  let m
  while ((m = relRe.exec(relsXml || ''))) {
    const id = m[0].match(/\bId="([^"]+)"/)
    const target = m[0].match(/\bTarget="([^"]+)"/)
    if (id && target) {
      let p = decodeXml(target[1]).replace(/^\//, '')
      if (!p.startsWith('xl/')) p = 'xl/' + p
      rels[id[1]] = p
    }
  }
  const sheets = []
  const shRe = /<sheet\b[^>]*\/?>/g
  let i = 0
  while ((m = shRe.exec(workbookXml || ''))) {
    const tag = m[0]
    const name = tag.match(/\bname="([^"]*)"/)
    const rid = tag.match(/\br:id="([^"]+)"/) || tag.match(/\s\w+:id="([^"]+)"/)
    const label = name ? decodeXml(name[1]) : `Sheet${i + 1}`
    const target = rid ? rels[rid[1]] : null
    if (target) sheets.push({ name: label, target })
    i += 1
  }
  return sheets
}

function parseWorksheet(xml, shared, xfFmtIds, limits) {
  const rows = []
  let cells = 0
  let truncated = false
  let rowIdx = -1
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g
  let rm
  while ((rm = rowRe.exec(xml))) {
    const rAttr = rm[1].match(/\br="(\d+)"/)
    if (rAttr) rowIdx = Number(rAttr[1]) - 1
    else rowIdx += 1
    const cellsMap = new Map()
    const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
    let cm
    while ((cm = cRe.exec(rm[2]))) {
      if (cells >= limits.maxCells) { truncated = true; break }
      const attrs = cm[1]
      const inner = cm[2] || ''
      const ref = attrs.match(/\br="([A-Z]+)(\d+)"/)
      let col = colToIndex(ref ? ref[1] : '')
      if (col < 0) col = cellsMap.size
      const t = (attrs.match(/\bt="([^"]+)"/) || [])[1] || ''
      const sIdx = attrs.match(/\bs="(\d+)"/)
      const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)
      const v = vMatch ? decodeXml(vMatch[1]) : ''
      let val = ''
      if (t === 's') {
        const idx = Number(v)
        val = shared[idx] != null ? shared[idx] : ''
      } else if (t === 'inlineStr') {
        let text = ''
        const isInner = inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g
        let tm
        while ((tm = tRe.exec(isInner))) text += tm[1] != null ? decodeXml(tm[1]) : ''
        val = text
      } else if (t === 'str') {
        val = v
      } else if (t === 'b') {
        val = v === '1' ? 'TRUE' : 'FALSE'
      } else if (t === 'e') {
        val = v
      } else {
        // 数字（含日期样式）
        const fmtId = sIdx ? xfFmtIds[Number(sIdx[1])] : undefined
        if (DATE_FMT_IDS.has(fmtId) && v !== '' && Number.isFinite(Number(v))) val = serialToDate(Number(v))
        else val = v
      }
      cellsMap.set(col, val)
      cells += 1
    }
    if (cellsMap.size) {
      const maxCol = Math.max(...cellsMap.keys())
      const row = new Array(maxCol + 1).fill('')
      for (const [col, val] of cellsMap) row[col] = val
      while (rows.length < rowIdx) rows.push([])
      rows[rowIdx] = row
    }
    if (truncated) break
  }
  return { rows, truncated }
}

export function parseXlsx(input) {
  const data = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (data.length > TABLE_LIMITS.maxBytes) throw fail('tableTooLarge', '表格文件过大（上限 20 MB）')
  let count = 0
  let total = 0
  let entries
  try {
    entries = unzipSync(data, {
      filter: (f) => {
        count += 1
        if (count > TABLE_LIMITS.maxEntries) throw fail('tableTooLarge', '压缩包条目数超过上限')
        if (f.originalSize > TABLE_LIMITS.maxEntryBytes) throw fail('tableTooLarge', '压缩包内单个文件过大')
        total += f.originalSize
        if (total > TABLE_LIMITS.maxEntryBytes * 2) throw fail('tableTooLarge', '压缩包解压总量超过上限')
        return true
      },
    })
  } catch (e) {
    if (e && e.code === 'tableTooLarge') throw e
    throw fail('tableBadXlsx', '不是有效的 xlsx 文件（ZIP 结构损坏或被截断）')
  }
  if (!entries['xl/workbook.xml']) throw fail('tableBadXlsx', '不是有效的 xlsx 文件（缺少 workbook.xml）')
  const workbookXml = strFromU8(entries['xl/workbook.xml'])
  const relsXml = entries['xl/_rels/workbook.xml.rels'] ? strFromU8(entries['xl/_rels/workbook.xml.rels']) : ''
  const sharedXml = entries['xl/sharedStrings.xml'] ? strFromU8(entries['xl/sharedStrings.xml']) : ''
  const stylesXml = entries['xl/styles.xml'] ? strFromU8(entries['xl/styles.xml']) : ''
  const shared = sharedStringsOf(sharedXml)
  const xfFmtIds = stylesOf(stylesXml)
  const list = sheetListOf(workbookXml, relsXml)
  if (!list.length) throw fail('tableBadXlsx', 'xlsx 中没有工作表')
  const sheets = []
  for (const sh of list) {
    if (!entries[sh.target]) continue
    const parsed = parseWorksheet(strFromU8(entries[sh.target]), shared, xfFmtIds, TABLE_LIMITS)
    sheets.push({ name: sh.name, rows: parsed.rows, truncated: parsed.truncated })
  }
  if (!sheets.length) throw fail('tableBadXlsx', 'xlsx 中没有可读取的工作表')
  return { sheets }
}
