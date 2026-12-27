// 拖入文件 → 推荐处理动作（补足 filetype.js 只有「按扩展名归类」、无意图推荐的缺口）。
// 纯本地、零依赖、不读文件内容；多义扩展名按置信度排序，混合文件按类型分组并推荐批量队列。
import { extOf, typeOfName } from './filetype.js'

// 每类文件的候选工序（按置信度从高到低）。titleKey 复用导航词条，五语天然齐全。
const BY_TYPE = {
  archive: [
    { route: '/archive?ws=extract', titleKey: 'nav.zipExtract', confidence: 0.96, reasonKey: 'shell.hintArchive' },
    { route: '/archive?ws=repair', titleKey: 'nav.repair', confidence: 0.74, reasonKey: 'shell.hintRepair' },
    { route: '/hash', titleKey: 'nav.hash', confidence: 0.62, reasonKey: 'shell.hintHash' },
    { route: '/archive?ws=compress', titleKey: 'nav.zipCompress', confidence: 0.42, reasonKey: 'shell.hintCompress' },
  ],
  pdf: [
    { route: '/pdf?ws=tools', titleKey: 'nav.pdfTools', confidence: 0.97, reasonKey: 'shell.hintPdf' },
    { route: '/unlock?ws=unlock', titleKey: 'nav.docUnlock', confidence: 0.68, reasonKey: 'shell.hintUnlock' },
    { route: '/doc-convert', titleKey: 'nav.docConvert', confidence: 0.55, reasonKey: 'shell.hintConvert' },
  ],
  image: [
    { route: '/image-convert', titleKey: 'nav.imageConvert', confidence: 0.96, reasonKey: 'shell.hintImage' },
    { route: '/exif', titleKey: 'nav.exif', confidence: 0.82, reasonKey: 'shell.hintExif' },
    { route: '/ocr', titleKey: 'nav.ocr', confidence: 0.72, reasonKey: 'shell.hintOcr' },
    { route: '/qr-code', titleKey: 'nav.qrCode', confidence: 0.58, reasonKey: 'shell.hintQr' },
  ],
  video: [
    { route: '/media?ws=convert', titleKey: 'nav.mediaConvert', confidence: 0.95, reasonKey: 'shell.hintMedia' },
    { route: '/video-privacy', titleKey: 'nav.videoPrivacy', confidence: 0.78, reasonKey: 'shell.hintPrivacy' },
  ],
  audio: [
    { route: '/media?ws=convert', titleKey: 'nav.mediaConvert', confidence: 0.96, reasonKey: 'shell.hintMedia' },
    { route: '/media?ws=pro', titleKey: 'nav.mediaPro', confidence: 0.62, reasonKey: 'shell.hintAdvanced' },
  ],
  // 文本类文件（.txt/.md/.log…）没有「只粘贴文本」的消费方，只推荐真正能打开文件的工序：
  // 文档转换（md/txt → PDF）与公众号排版（md → 微信 HTML）。
  text: [
    { route: '/doc-convert', titleKey: 'nav.docConvert', confidence: 0.94, reasonKey: 'shell.hintConvert' },
    { route: '/wechat-article', titleKey: 'nav.wechatArticle', confidence: 0.72, reasonKey: 'shell.hintWechat' },
  ],
  other: [
    { route: '/hash', titleKey: 'nav.hash', confidence: 0.86, reasonKey: 'shell.hintHash' },
    { route: '/batch', titleKey: 'nav.batch', confidence: 0.64, reasonKey: 'shell.hintBatch' },
  ],
}

// 多义扩展名消歧：特定格式覆盖默认类型候选
const BY_EXT = {
  zip: [
    { route: '/archive?ws=extract', titleKey: 'nav.zipExtract', confidence: 0.98, reasonKey: 'shell.hintArchive' },
    { route: '/archive?ws=repair', titleKey: 'nav.repair', confidence: 0.80, reasonKey: 'shell.hintRepair' },
    { route: '/hash', titleKey: 'nav.hash', confidence: 0.64, reasonKey: 'shell.hintHash' },
    { route: '/archive?ws=compress', titleKey: 'nav.zipCompress', confidence: 0.45, reasonKey: 'shell.hintSplit' },
  ],
  z01: [{ route: '/archive?ws=extract', titleKey: 'nav.zipExtract', confidence: 0.99, reasonKey: 'shell.hintSplit' }],
  '7z': [
    { route: '/archive?ws=convert', titleKey: 'nav.archive', confidence: 0.95, reasonKey: 'shell.hintArchive' },
    { route: '/archive?ws=repair', titleKey: 'nav.repair', confidence: 0.70, reasonKey: 'shell.hintRepair' },
  ],
  rar: [
    { route: '/archive?ws=convert', titleKey: 'nav.archive', confidence: 0.95, reasonKey: 'shell.hintArchive' },
    { route: '/archive?ws=repair', titleKey: 'nav.repair', confidence: 0.70, reasonKey: 'shell.hintRepair' },
  ],
  svg: [
    { route: '/svg-tool', titleKey: 'nav.svgTool', confidence: 0.96, reasonKey: 'shell.hintSvg' },
    { route: '/image-convert', titleKey: 'nav.imageConvert', confidence: 0.65, reasonKey: 'shell.hintImage' },
  ],
  md: [
    { route: '/doc-convert', titleKey: 'nav.docConvert', confidence: 0.94, reasonKey: 'shell.hintConvert' },
    { route: '/wechat-article', titleKey: 'nav.wechatArticle', confidence: 0.86, reasonKey: 'shell.hintWechat' },
  ],
  html: [
    { route: '/doc-convert', titleKey: 'nav.docConvert', confidence: 0.92, reasonKey: 'shell.hintConvert' },
    { route: '/wechat-article', titleKey: 'nav.wechatArticle', confidence: 0.72, reasonKey: 'shell.hintWechat' },
  ],
}

export function hintsForFiles(files) {
  const list = (files || []).map((f) => (typeof f === 'string' ? f : f.name)).filter(Boolean)
  if (!list.length) return { files: [], groups: [], actions: [], mixed: false }

  const byType = new Map()
  for (const name of list) {
    const ext = extOf(name)
    const type = typeOfName(name)
    if (!byType.has(type)) byType.set(type, [])
    byType.get(type).push({ name, ext })
  }
  const groups = [...byType.entries()].map(([type, items]) => ({ type, count: items.length, items }))
  const mixed = groups.length > 1 || list.length > 1

  // 混合文件：先推荐批处理，再按类型组各给一条最优动作
  const seen = new Set()
  const actions = []
  const push = (a) => { if (a && !seen.has(a.route)) { seen.add(a.route); actions.push(a) } }
  if (mixed) {
    push({ route: '/batch', titleKey: 'nav.batch', confidence: 0.97, reasonKey: 'shell.hintBatch', count: list.length })
  }
  for (const g of groups) {
    const special = g.items.find((i) => BY_EXT[i.ext])
    // 多文件优先展示覆盖该类全部文件的动作；存在多义扩展名时按精确规则消歧
    const ordered = g.items.length > 1 && !special
      ? (BY_TYPE[g.type] || BY_TYPE.other)
      : (special ? BY_EXT[special.ext] : BY_TYPE[g.type] || BY_TYPE.other)
    for (const c of ordered) push({ ...c, count: g.count, type: g.type })
    if (!mixed) break
  }
  return { files: list, groups, actions: actions.slice(0, 3), mixed }
}

// 供断言使用：全部候选路由均真实存在
export function allHintRoutes() {
  return [...new Set([...Object.values(BY_TYPE), ...Object.values(BY_EXT)].flat().map((a) => a.route))]
}
