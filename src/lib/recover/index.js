// 本地密码恢复工作台 · 统一 API 层。
//
// 组合 keyfinder(MIT) 的纯算法 + 本项目纸锁移除，暴露给 DocUnlock.vue：
//   detectFile(bytes, filename)      —— 多格式检测，返回「能否恢复/方案/参数」
//   recoverPassword(info, opts)      —— 多核 Web Worker 密码恢复（P2）
//   exportHash(info, password?)      —— hashcat hash 导出（P4）
//   decryptWithPassword(bytes, info, password) —— 已知密码解密（P4）
//   stripApplicable(file)            —— 纸锁移除（P1，见 paperlock.js）
//
// 隐私铁律：全部在浏览器内存完成，零上传、零后端、零追踪。
// 授权：keyfinder MIT（见 LICENSE.keyfinder）；词表 SecLists/SCOWL（见 NOTICE.wordlists.md）。
// 仅用于你有权限的文件。

import { detect } from './formats.js'
import { makeVerifier } from './oldoffice.js'
import { CrackEngine } from './engine.js'
import { COMMON, jobSource, estimateTotal, buildCharset } from './search.js'
import { analyze as analyzeDoc, decrypt as decryptDoc } from './doc.js'
import { toHex } from './md5.js'

// recover 取值 -> UI 语义（供视图着色/文案，中文在 i18n 层）
//   full     : 能恢复密码 + 下载解锁副本（老 Word .doc）
//   password : 能恢复密码（返回密码，部分格式可另存解锁副本）
//   none     : 未受密码保护
//   soon     : 已识别但暂不支持恢复
//   no       : 强加密，不可行
export const RECOVER_KINDS = ['full', 'password', 'none', 'soon', 'no']

/**
 * 检测文件。返回 keyfinder 的 detect 结果，并补充：
 *   - kind：recover 值
 *   - canRecover：boolean
 *   - canPaperLock：boolean（是否值得尝试纸锁移除）
 */
export function detectFile(bytes, filename = '') {
  const info = detect(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []), filename)
  const name = String(filename || '').toLowerCase()
  return {
    ...info,
    kind: info.recover,
    canRecover: info.recover === 'full' || info.recover === 'password',
    // 纸锁：OOXML 保护标记 / ZIP 伪加密 / PDF 权限——detect 判 none 也可能是纸锁
    canPaperLock: /\.(docx|docm|xlsx|xlsm|pptx|pptm)$/.test(name)
      || name.endsWith('.zip')
      || name.endsWith('.pdf'),
  }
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

/** 从 detect 结果抽出 makeVerifier 需要的参数 */
export function extractVerifyParams(info) {
  // detect 已经把各方案的参数摊在顶层（salt/encVerifier/... 或 zip/zipaes/pdf 子对象）
  const p = {}
  for (const k of ['mode', 'salt', 'encVerifier', 'encVerifierHash', 'keyBytes', 'hashAlg', 'spinCount', 'tableName']) {
    if (info[k] != null) p[k] = info[k]
  }
  if (info.zip) p.zip = info.zip
  if (info.zipaes) p.zipaes = info.zipaes
  if (info.pdf) p.pdf = info.pdf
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

/**
 * 已知密码解密，另存解锁副本（当前实现 Word .doc；其它格式交给对应库）。
 * @returns {Promise<{blob:Blob, name:string}>|null}
 */
export async function decryptWithPassword(bytes, info, password, filename = '') {
  const name = String(filename || '').toLowerCase()
  if (/\.doc$/i.test(name) && info.mode === undefined) {
    // 老 Word：用 doc.js 的整文件解密
    try {
      const a = analyzeDoc(bytes)
      if (a && a.encrypted) {
        const out = decryptDoc(bytes, String(password || ''))
        return {
          blob: new Blob([out], { type: 'application/msword' }),
          name: String(filename).replace(/\.doc$/i, '') + '-unlocked.doc',
        }
      }
    } catch { /* fallthrough */ }
  }
  return null
}

// 词表策略：内置 COMMON（紧凑，公共知识）；大词表由调用方按需加载为 string[] 传入。
export { COMMON, buildCharset }
