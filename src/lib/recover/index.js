// 本地密码恢复工作台 · 统一 API 层。
//
// 组合 keyfinder(MIT) 的纯算法 + 本项目纸锁移除/PDF 解密，暴露给 DocUnlock.vue：
//   detectFile(bytes, filename)      —— 多格式检测，返回「能否恢复/方案/参数/纸锁」
//   recoverPassword(info, opts)      —— 多核 Web Worker 密码恢复（P2）
//   exportHash(bytes, info, filename)—— hashcat hash 导出（P4）
//   decryptWithPassword(bytes, info, password, filename) —— 已知密码解密（P4）
//   stripApplicable(file)            —— 纸锁移除（P1，见 paperlock.js）
//
// 隐私铁律：全部在浏览器内存完成，零上传、零后端、零追踪。
// 授权：keyfinder MIT（见 LICENSE.keyfinder）；词表 SecLists/SCOWL（见 NOTICE.wordlists.md）。
// 仅用于你有权限的文件。

import { ZipReader, BlobReader, BlobWriter, ZipWriter, Uint8ArrayReader, Uint8ArrayWriter } from '@zip.js/zip.js'
import { detect } from './formats.js'
import { makeVerifier } from './oldoffice.js'
import { CrackEngine } from './engine.js'
import { COMMON, jobSource, estimateTotal, buildCharset } from './search.js'
import { analyze as analyzeDoc, decrypt as decryptDoc, verifyPassword as verifyDocPassword } from './doc.js'
import { toHex } from './md5.js'
import { qpdfDecrypt } from './qpdf.js'
import { isFakeEncryptedZip, detectOoxmlPaperLock, isOoxmlName } from './paperlock-core.js'

// recover 取值 -> UI 语义（供视图着色/文案，中文在 i18n 层）
//   full     : 能恢复密码 + 下载解锁副本（老 Word .doc）
//   password : 能恢复密码（返回密码，部分格式可另存解锁副本）
//   paper    : 纸锁（内容未加密，仅保护标记/伪加密/权限限制）——一键移除即可
//   none     : 未受密码保护
//   soon     : 已识别但暂不支持恢复
//   no       : 强加密，不可行
export const RECOVER_KINDS = ['full', 'password', 'paper', 'none', 'soon', 'no']

function errCode(code, detail) {
  const e = new Error(code)
  e.code = code
  if (detail) e.detail = detail
  return e
}

// Vue reactive 代理会让嵌套对象变成 Proxy，structuredClone(postMessage) 无法克隆；
// 这里把参数深拷贝成纯对象/纯 Uint8Array，确保 Worker 通信稳定。
function clonePlain(v) {
  if (v == null || typeof v !== 'object') return v
  if (ArrayBuffer.isView(v)) {
    return new Uint8Array(Array.from(v))
  }
  if (Array.isArray(v)) return v.map(clonePlain)
  const out = {}
  for (const k of Object.keys(v)) out[k] = clonePlain(v[k])
  return out
}

/**
 * 检测文件。返回 keyfinder 的 detect 结果，并补充：
 *   - kind：recover 值（含 paper 纸锁）
 *   - canRecover：boolean
 *   - canPaperLock：boolean（是否值得尝试纸锁移除）
 *   - paperKind：'ooxml' | 'zip-fake' | 'pdf-perms' | null
 */
export function detectFile(bytes, filename = '') {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  const info = detect(b, filename)
  const name = String(filename || '').toLowerCase()
  const out = {
    ...info,
    kind: info.recover,
    canRecover: info.recover === 'full' || info.recover === 'password',
    canPaperLock: false,
    paperKind: null,
  }

  // ZIP 伪加密：加密位被置位但数据未加密 → 清位即可，不应引导用户去跑字典
  if (name.endsWith('.zip') && (out.recover === 'password' || out.encrypted)) {
    if (isFakeEncryptedZip(b)) {
      return { ...out, kind: 'paper', canRecover: false, canPaperLock: true, paperKind: 'zip-fake' }
    }
  }

  // OOXML 纸锁：只读/编辑限制、工作表保护等（内容未加密）
  if (isOoxmlName(name) && out.recover === 'none') {
    const lock = detectOoxmlPaperLock(b)
    if (lock) {
      return {
        ...out, kind: 'paper', canRecover: false, canPaperLock: true, paperKind: 'ooxml',
      }
    }
    return out
  }

  if (name.endsWith('.pdf')) {
    if (!out.encrypted) return out
    // 空用户密码可验证（RC4 系）→ 只是权限锁，不需要「恢复密码」
    if (out.recover === 'password') {
      try {
        if (makeVerifier(extractVerifyParams(out))('')) {
          return { ...out, kind: 'paper', canRecover: false, canPaperLock: true, paperKind: 'pdf-perms' }
        }
      } catch { /* 验证失败则按常规处理 */ }
    }
    // 加密 PDF 都可以尝试空密码去除权限（AES 权限锁也可），失败会给出「需要打开密码」提示
    return { ...out, canPaperLock: true }
  }

  return out
}

/**
 * 构造恢复配置（候选生成 phases + brute）。
 * opts = {
 *   useCommon:boolean, useDictionary:boolean, dictionary:string[],
 *   customWords:string[], mangle:boolean,
 *   brute:{charset,minLen,maxLen}|null,
 *   numWorkers:number
 * }
 */
function buildConfig(info, opts) {
  const phases = []
  if (opts.useCommon !== false) {
    phases.push({ label: 'common', words: COMMON, mangle: false })
  }
  if (opts.useDictionary && opts.dictionary && opts.dictionary.length) {
    phases.push({ label: 'dictionary', words: opts.dictionary, mangle: !!opts.mangle })
  }
  if (opts.customWords && opts.customWords.length) {
    phases.push({ label: 'custom', words: opts.customWords, mangle: !!opts.mangle })
  }
  return {
    phases,
    brute: opts.brute || null,
    numWorkers: Math.max(1, Math.min(64, Number(opts.numWorkers) || 4)),
  }
}

/**
 * 多核密码恢复。progress 回调收到 {totalChecked, elapsed, estimatedTotal, label}。
 * 返回 {found, password, totalChecked, elapsed, exhausted, stopped, error}。
 *
 * 注意：CrackEngine 在浏览器里用 new Worker(new URL('./worker.js', import.meta.url), {type:'module'})。
 * Node 单测不调用本函数（Worker 不可用），只测 detect/verify/hash/纸锁纯逻辑。
 */
export function recoverPassword(info, opts = {}, { onProgress, onFound, onEngine } = {}) {
  if (!info || !info.canRecover) throw new Error('该文件不支持密码恢复。')
  const verify = extractVerifyParams(info)
  const config = buildConfig(info, opts)
  const engine = new CrackEngine({ numWorkers: config.numWorkers })
  if (onEngine) onEngine(engine)
  const jobSrc = jobSource(config)
  const estimatedTotal = estimateTotal(config)
  return engine
    .run({ verify, jobSource: jobSrc, estimatedTotal, onProgress, onFound })
    .then((r) => ({ ...r, password: r.found }))
}

/** 从 detect 结果抽出 makeVerifier 需要的参数（深拷贝为纯数据，可 postMessage） */
export function extractVerifyParams(info) {
  const p = {}
  for (const k of ['mode', 'salt', 'encVerifier', 'encVerifierHash', 'keyBytes', 'hashAlg', 'spinCount', 'tableName']) {
    if (info[k] != null) p[k] = clonePlain(info[k])
  }
  if (info.zip) p.zip = clonePlain(info.zip)
  if (info.zipaes) p.zipaes = clonePlain(info.zipaes)
  if (info.pdf) p.pdf = clonePlain(info.pdf)
  return p
}

/** 单密码校验（供「我记得一个密码」快速验证，无需跑 Worker） */
export function verifyOne(info, password) {
  if (!info || !info.canRecover) throw new Error('该文件不支持密码校验。')
  return makeVerifier(extractVerifyParams(info))(String(password ?? ''))
}

/**
 * hashcat / John hash 导出。当前覆盖老 Office（$oldoffice$0，mode 9700）。
 * Word .doc 通过 analyze 直接给 hashString；其它格式按其公开格式拼装。
 * @returns {string|null} hash 行，或 null（该格式无导出支持）
 */
export function exportHash(bytes, info, filename = '') {
  const name = String(filename || '').toLowerCase()
  if (/\.(doc|xls|ppt)$/.test(name)) {
    try {
      const a = analyzeDoc(bytes)
      if (a && a.hashString) return a.hashString
    } catch { /* 落到下面的通用拼装 */ }
  }
  const p = extractVerifyParams(info)
  if (p.salt && p.encVerifier && p.encVerifierHash) {
    return '$oldoffice$0$' + toHex(p.salt) + '$' + toHex(p.encVerifier) + '$' + toHex(p.encVerifierHash)
  }
  return null
}

const baseNoExt = (name) => String(name || 'file').replace(/\.[^.]+$/, '')

async function decryptZipWithPassword(bytes, info, pw, filename) {
  if (info && info.canRecover) {
    let ok = false
    try { ok = verifyOne(info, pw) } catch { ok = true }
    if (!ok) throw errCode('wrongPassword')
  }
  let reader
  try {
    reader = new ZipReader(new BlobReader(new Blob([bytes])), { password: pw })
    const entries = await reader.getEntries()
    if (!entries.length) throw errCode('decryptFailed')
    const out = new ZipWriter(new BlobWriter('application/zip'))
    for (const e of entries) {
      if (e.directory) {
        await out.add(e.filename, null, { directory: true, lastModDate: e.lastModDate })
        continue
      }
      let data
      try {
        data = await e.getData(new Uint8ArrayWriter(), { password: pw })
      } catch (err) {
        if (/password/i.test(String(err && err.message))) throw errCode('wrongPassword')
        throw errCode('decryptFailed', String(err && err.message))
      }
      if (!data) throw errCode('decryptFailed')
      await out.add(e.filename, new Uint8ArrayReader(data), { lastModDate: e.lastModDate })
    }
    const blob = await out.close()
    return { blob, name: `${baseNoExt(filename)}-unlocked.zip` }
  } finally {
    if (reader) await reader.close().catch(() => {})
  }
}

async function decryptPdfWithPassword(bytes, info, pw, filename) {
  if (info && info.recover === 'password' && info.mode === 'pdf-rc4') {
    let ok = false
    try { ok = verifyOne(info, pw) } catch { ok = true }
    if (!ok) throw errCode('wrongPassword')
  }
  const out = await qpdfDecrypt(bytes, pw)
  return { blob: new Blob([out], { type: 'application/pdf' }), name: `${baseNoExt(filename)}-unlocked.pdf` }
}

/**
 * 已知密码解密，另存解锁副本。
 * 支持：老 Word .doc（RC4-40）、ZIP（ZipCrypto / WinZip-AES）、PDF（任意加密，qpdf）。
 * 其它格式返回 null（视图提示暂不支持）。
 * @returns {Promise<{blob:Blob, name:string}|null>}
 */
export async function decryptWithPassword(bytes, info, password, filename = '') {
  const name = String(filename || '').toLowerCase()
  const pw = String(password ?? '')
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])

  if (/\.doc$/.test(name)) {
    let a
    try { a = analyzeDoc(b) } catch { a = null }
    if (!a || !a.ok || !a.encrypted) return null
    if (a.scheme !== 'rc4-40') throw errCode('decryptUnsupported')
    let ok = false
    try { ok = verifyOne(info, pw) } catch { ok = false }
    if (!ok) {
      // info 可能未带参数（直接传 analyze 结果），退回 doc.verifyPassword
      try { ok = verifyDocPassword(a, pw) } catch { ok = false }
    }
    if (!ok) throw errCode('wrongPassword')
    const out = decryptDoc(b, pw)
    return { blob: new Blob([out], { type: 'application/msword' }), name: `${baseNoExt(filename)}-unlocked.doc` }
  }
  if (name.endsWith('.zip')) return decryptZipWithPassword(b, info, pw, filename)
  if (name.endsWith('.pdf')) return decryptPdfWithPassword(b, info, pw, filename)
  return null
}

// 词表策略：内置 COMMON（前 2000 条弱口令）；更大词表由调用方按需加载为 string[] 传入。
export { COMMON, buildCharset }
