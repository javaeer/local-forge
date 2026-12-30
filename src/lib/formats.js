import { getByRoute } from './tool-registry.js'

// 归档格式与压缩选项（驱动创建/转换/合并的格式选择器）
// 网页端可靠创建 = ZIP / TAR / TAR.GZ（自研写入器）；
// 7Z / ISO / XZ / ZST / BZ2 等创建需原版专有 WASM 模块，仅作解压源，不在此列。
export const CREATE_FORMATS = [
  { ext: 'zip', label: 'ZIP', note: '通用压缩包（支持密码/分卷）' },
  { ext: 'tar', label: 'TAR', note: '未压缩 tar 归档（USTAR）' },
  { ext: 'tar.gz', label: 'TAR.GZ', note: 'gzip 压缩' },
]

// TAR 仅支持 gzip 压缩；ZIP 内部恒用 DEFLATE。其余算法需专有 WASM，故仅列真实可用项。
export const COMPRESSIONS = [
  { id: 'NONE', label: '不压缩' },
  { id: 'GZIP', label: 'GZIP' },
]

// 工具目录（按能力归类，全部为本地已实现且可正常使用的功能，无死链）
// 分组名与 nav.js 的 group 保持一致，避免首页与侧边栏归类不一致。
// 说明：group / title / desc 为「中文原值」，保留以避免破坏其它引用；
// groupKey / titleKey / descKey 为 i18n 键，视图渲染时按当前语言取（见 Home.vue）。
export const TOOLS = [
  {
    group: '压缩 / 归档', groupKey: 'home.g.zip',
    items: [
      { to: '/batch', icon: 'bi-list-task', titleKey: 'home.t.batch', descKey: 'home.d.batch', title: '批处理工作台', desc: '多文件一次套用同一工序或预设；可前台预览，也可投递任务中心后台执行' },
      { to: '/archive?ws=compress', icon: 'bi-file-earmark-zip', titleKey: 'home.t.zipCompress', descKey: 'home.d.zipCompress', title: '压缩为 ZIP', desc: '多文件/文件夹打包，支持 AES 密码、压缩级别' },
      { to: '/archive?ws=compress&split=1', icon: 'bi-scissors', titleKey: 'home.t.zipSplit', descKey: 'home.d.zipSplit', title: '拆分 ZIP（分卷）', desc: '按指定大小切分为多卷 ZIP' },
      { to: '/archive?ws=compress&password=1', icon: 'bi-lock', titleKey: 'home.t.zipPassword', descKey: 'home.d.zipPassword', title: '密码保护 ZIP', desc: '用 AES-256 加密保护 ZIP' },
      { to: '/archive?ws=extract', icon: 'bi-door-open', titleKey: 'home.t.zipExtract', descKey: 'home.d.zipExtract', title: '解压 ZIP', desc: '列出条目、单文件/全部下载，支持加密与分卷' },
      { to: '/archive?ws=convert&mode=merge', icon: 'bi-intersect', titleKey: 'home.t.archiveMerge', descKey: 'home.d.archiveMerge', title: '合并归档', desc: '将多个归档合并为一个' },
      { to: '/archive?ws=convert&mode=convert&to=zip', icon: 'bi-arrow-down-up', titleKey: 'home.t.archiveToZip', descKey: 'home.d.archiveToZip', title: '转换归档为 ZIP', desc: '7Z/RAR/TAR/APK… 转 ZIP' },
    ],
  },
  {
    group: '创建归档', groupKey: 'home.g.create',
    items: [
      { to: '/archive?ws=convert&mode=create&fmt=tar', icon: 'bi-file-earmark', titleKey: 'home.t.tarCreate', descKey: 'home.d.tarCreate', title: '创建 TAR', desc: '未压缩 tar 归档' },
      { to: '/archive?ws=convert&mode=create&fmt=tar.gz', icon: 'bi-file-earmark', titleKey: 'home.t.targzCreate', descKey: 'home.d.targzCreate', title: '创建 TAR.GZ', desc: 'gzip 压缩归档' },
    ],
  },
  {
    group: '解压 / 提取', groupKey: 'home.g.extract',
    items: [
      { to: '/archive?ws=convert&mode=extract', icon: 'bi-archive', titleKey: 'home.t.extractMulti', descKey: 'home.d.extractMulti', title: '多格式解压', desc: 'RAR/7Z/TAR/ISO/DNG/WIM/APK/IPSW… 200+ 格式' },
    ],
  },
  {
    group: '媒体转换', groupKey: 'home.g.media',
    items: [
      { to: '/media?ws=convert', icon: 'bi-arrow-left-right', titleKey: 'home.t.mediaConvert', descKey: 'home.d.mediaConvert', title: '音视频转换', desc: 'MP4/WebM/MOV/MP3/WAV 互转（ffmpeg 多线程）' },
      { to: '/media?ws=convert&mode=compress', icon: 'bi-speedometer2', titleKey: 'home.t.mediaCompress', descKey: 'home.d.mediaCompress', title: '压缩媒体', desc: '降低码率缩小体积' },
      { to: '/media?ws=convert&mode=zip', icon: 'bi-music-note', titleKey: 'home.t.mediaFromZip', descKey: 'home.d.mediaFromZip', title: 'ZIP → MP3/MP4', desc: '从压缩包内提取媒体' },
      { to: '/media?ws=pro&tab=gif', icon: 'bi-film', titleKey: 'home.t.videoGif', descKey: 'home.d.videoGif', title: '视频转 GIF', desc: '录屏/视频转表情包，可调帧率与宽度' },
      { to: '/media?ws=pro&tab=audio', icon: 'bi-music-note-beamed', titleKey: 'home.t.audioExtract', descKey: 'home.d.audioExtract', title: '提取音频', desc: '从视频扒出音轨，默认流拷贝无损' },
      { to: '/media?ws=pro&tab=frames', icon: 'bi-images', titleKey: 'home.t.videoFrames', descKey: 'home.d.videoFrames', title: '视频抽帧', desc: '按间隔导出图片并打包 ZIP' },
      { to: '/media?ws=pro&tab=clip', icon: 'bi-scissors', titleKey: 'home.t.videoClip', descKey: 'home.d.videoClip', title: '裁剪片段', desc: '只保留指定时间段，默认不重编码' },
      { to: '/media-fetch', icon: 'bi-cloud-download', titleKey: 'home.t.mediaFetch', descKey: 'home.d.mediaFetch', title: '媒体链接导入', desc: '本地拉取并合并你自己的媒体直链；跨域可选自托管桥接，零上传' },
    ],
  },
  {
    group: '图片工序', groupKey: 'home.g.image',
    items: [
      { to: '/image-convert', icon: 'bi-image', titleKey: 'home.t.imgConvert', descKey: 'home.d.imgConvert', title: '图片格式转换', desc: 'PNG/JPG/WEBP/AVIF 互转（浏览器原生解码）' },
      { to: '/image-convert?mode=compress', icon: 'bi-badge-ad', titleKey: 'home.t.imgCompress', descKey: 'home.d.imgCompress', title: '压缩图片', desc: 'PNG 走 upng 有损量化保透明（类 TinyPNG），JPG/WEBP/AVIF 走原生编码' },
      { to: '/image-convert?mode=view', icon: 'bi-eye', titleKey: 'home.t.imgView', descKey: 'home.d.imgView', title: '查看图片', desc: '本地预览，不出户' },
      { to: '/image-crop', icon: 'bi-crop', titleKey: 'home.t.imgCrop', descKey: 'home.d.imgCrop', title: '裁剪图片', desc: '按比例手动框选裁剪（智能 / 锚点定位），导出选定格式' },
      { to: '/image-watermark', icon: 'bi-droplet', titleKey: 'home.t.imgWatermark', descKey: 'home.d.imgWatermark', title: '图片加水印', desc: '文字水印、位置与透明度可调，支持平铺' },
      { to: '/image-resize', icon: 'bi-aspect-ratio', titleKey: 'home.t.imgResize', descKey: 'home.d.imgResize', title: '调整图片尺寸', desc: '按最长边等比缩放，导出指定格式与质量' },
      { to: '/image-idphoto', icon: 'bi-person-badge', titleKey: 'home.t.imgIdPhoto', descKey: 'home.d.imgIdPhoto', title: '证件照', desc: '一寸 / 二寸 / 签证 6 档预设，300 DPI 精确像素，手动框选' },
      { to: '/app-icon', icon: 'bi-app-indicator', titleKey: 'home.t.appIcon', descKey: 'home.d.appIcon', title: 'App 图标生成器', desc: '已有 Logo 一次裁剪/留白，批量导出 App Store / Google Play / iOS / Android 预设 PNG' },
    ],
  },
  {
    group: '二维码 / 条码', groupKey: 'home.g.qr',
    items: [
      { to: '/qr-code', icon: 'bi-qr-code', titleKey: 'home.t.qrGen', descKey: 'home.d.qrGen', title: '生成二维码', desc: '网址/WiFi/名片/邮件/短信/定位，支持 Logo、SVG、自定义配色' },
      { to: '/qr-code?tab=decode', icon: 'bi-upc-scan', titleKey: 'home.t.qrDecode', descKey: 'home.d.qrDecode', title: '识别二维码', desc: '图片识别 · 摄像头扫码（ZXing-C++ WASM 本地内核）' },
      { to: '/qr-code?tab=batch', icon: 'bi-collection', titleKey: 'home.t.qrBatch', descKey: 'home.d.qrBatch', title: '批量生成二维码', desc: '多行内容一次生成，自动打包为 ZIP' },
    ],
  },
  {
    group: '校验 / 隐私', groupKey: 'home.g.check',
    items: [
      { to: '/hash', icon: 'bi-shield-check', titleKey: 'home.t.hashCheck', descKey: 'home.d.hashCheck', title: '文件哈希校验', desc: 'MD5/SHA-256/CRC32/BLAKE3… 核对下载文件是否被篡改' },
      { to: '/hash?tab=dup', icon: 'bi-copy', titleKey: 'home.t.dupFind', descKey: 'home.d.dupFind', title: '重复文件查找', desc: '按内容（SHA-256）找出完全相同的冗余文件' },
      { to: '/exif', icon: 'bi-eraser', titleKey: 'home.t.exifClean', descKey: 'home.d.exifClean', title: '照片隐私清理', desc: '查看并清除 GPS 定位、设备序列号与拍摄时间（画质无损）' },
      { to: '/video-privacy', icon: 'bi-shield-lock', titleKey: 'home.t.videoPrivacy', descKey: 'home.d.videoPrivacy', title: '视频元数据清理', desc: '清除视频 GPS / 设备元数据并清理音轨，全程本地零上传' },
      { to: '/ocr', icon: 'bi-card-text', titleKey: 'home.t.ocrImage', descKey: 'home.d.ocrImage', title: 'OCR 图片转文字', desc: '截图 / 照片 / 扫描件提取文字（本地 Tesseract 内核）' },
      { to: '/ocr?tab=pdf', icon: 'bi-file-earmark-text', titleKey: 'home.t.ocrPdf', descKey: 'home.d.ocrPdf', title: '扫描版 PDF 识别', desc: '逐页 OCR，支持页码范围与逐页打包 ZIP' },
    ],
  },
  {
    group: '文档 / PDF', groupKey: 'home.g.doc',
    items: [
      { to: '/pdf?ws=tools&mode=compress', icon: 'bi-file-earmark-pdf', titleKey: 'home.t.pdfCompress', descKey: 'home.d.pdfCompress', title: '压缩 PDF', desc: '重压缩内嵌图像减小体积' },
      { to: '/pdf?ws=tools&mode=preview', icon: 'bi-eye', titleKey: 'home.t.pdfPreview', descKey: 'home.d.pdfPreview', title: '预览 PDF', desc: '逐页渲染，本地查看' },
      { to: '/pdf?ws=tools&mode=merge', icon: 'bi-intersect', titleKey: 'home.t.pdfMerge', descKey: 'home.d.pdfMerge', title: '合并 PDF', desc: '将多个 PDF 合并为一个' },
      { to: '/pdf?ws=tools&mode=split', icon: 'bi-scissors', titleKey: 'home.t.pdfSplit', descKey: 'home.d.pdfSplit', title: '拆分 PDF', desc: '每页输出为独立 PDF' },
      { to: '/pdf?ws=tools&mode=privacy', icon: 'bi-shield-slash', titleKey: 'home.t.pdfCleanMeta', descKey: 'home.d.pdfCleanMeta', title: '清除 PDF 元数据', desc: '清空标题/作者/主题/关键词/自定义项与 XMP，本地处理' },
      { to: '/pdf?ws=tools&mode=encrypt', icon: 'bi-lock', titleKey: 'home.t.pdfEncrypt', descKey: 'home.d.pdfEncrypt', title: '加密 PDF（AES-256）', desc: '设置打开密码与打印/复制/编辑权限，本地 qpdf 内核' },
      { to: '/pdf-sign', icon: 'bi-pen', titleKey: 'home.t.pdfSign', descKey: 'home.d.pdfSign', title: 'PDF 签名', desc: '拖放签名图片摆位，按页叠加到 PDF，原文件不覆盖' },
      { to: '/pdf-redact', icon: 'bi-eye-slash', titleKey: 'home.t.pdfRedact', descKey: 'home.d.pdfRedact', title: 'PDF 永久涂黑', desc: '框选区域随整页重建成图片，涂黑不可逆；未标注页保留文字层' },
      { to: '/pdf-impose', icon: 'bi-grid-3x3', titleKey: 'home.t.pdfImpose', descKey: 'home.d.pdfImpose', title: 'PDF 拼版打印', desc: 'A4 8 格 / 4×6 6 格排图，页边距格间距可调，可选裁切参考线' },
      { to: '/pdf?ws=pro&tab=img2pdf', icon: 'bi-images', titleKey: 'home.t.img2pdf', descKey: 'home.d.img2pdf', title: '图片转 PDF', desc: '多张截图/照片合成一份 PDF（可选 A4）' },
      { to: '/pdf?ws=pro&tab=pdf2img', icon: 'bi-file-earmark-image', titleKey: 'home.t.pdf2img', descKey: 'home.d.pdf2img', title: 'PDF 转图片', desc: '逐页渲染 PNG/JPG 并打包 ZIP' },
      { to: '/pdf?ws=pro&tab=stamp', icon: 'bi-droplet', titleKey: 'home.t.pdfStamp', descKey: 'home.d.pdfStamp', title: 'PDF 加中文水印', desc: '居中/平铺水印与页码，原文件不变' },
      { to: '/pdf?ws=pro&tab=organize', icon: 'bi-fonts', titleKey: 'home.t.pdfText', descKey: 'home.d.pdfText', title: 'PDF 提取文本', desc: '整册旋转、删页、提取文字与编辑元数据' },
      { to: '/doc-convert', icon: 'bi-file-earmark-arrow-down', titleKey: 'home.t.docConvert', descKey: 'home.d.docConvert', title: '文档转换', desc: 'Markdown ↔ PDF / HTML 互转与反向提取，本地排版导出，纯本地' },
    ],
  },
  {
    group: 'Office 文档', groupKey: 'home.g.office',
    items: [
      { to: '/office?ws=clean', icon: 'bi-shield-slash', titleKey: 'home.t.officeClean', descKey: 'home.d.officeClean', title: '清除 Office 元数据', desc: '清空 docx/xlsx/pptx 的作者、公司、模板与自定义属性，本地处理' },
      { to: '/office?ws=media', icon: 'bi-images', titleKey: 'home.t.officeMedia', descKey: 'home.d.officeMedia', title: '提取 Office 内嵌图片', desc: '一次列出文档内全部图片，可单张下载或打包 ZIP' },
      { to: '/office-slim', icon: 'bi-image', titleKey: 'home.t.officeSlim', descKey: 'home.d.officeSlim', title: 'Office 图片瘦身', desc: '重压 docx/xlsx/pptx 内嵌 JPEG（质量可调），PNG 等格式保持不动' },
      { to: '/office-table', icon: 'bi-table', titleKey: 'home.t.officeTable', descKey: 'home.d.officeTable', title: 'Office 表格互转', desc: 'xlsx 只读解析 → CSV / TSV / JSON，多工作表预览与复制' },
    ],
  },
  {
    group: '分享 / 安全', groupKey: 'home.g.share',
    items: [
      { to: '/share-files', icon: 'bi-share', titleKey: 'home.t.p2pShare', descKey: 'home.d.p2pShare', title: 'P2P 分享文件', desc: 'WebRTC 点对点直传，不经服务器' },
      { to: '/unlock?ws=recovery', icon: 'bi-key', titleKey: 'home.t.zipRecover', descKey: 'home.d.zipRecover', title: '归档密码找回', desc: '本地找回自己归档的遗忘密码（AES）' },
      { to: '/unlock?ws=unlock', icon: 'bi-unlock', titleKey: 'home.t.docUnlock', descKey: 'home.d.docUnlock', title: '文档解锁', desc: '移除遗忘的文档保护/密码，本地恢复弱口令' },
      { to: '/archive?ws=repair', icon: 'bi-wrench', titleKey: 'home.t.archiveRepair', descKey: 'home.d.archiveRepair', title: '修复归档', desc: '尽力修复损坏的 ZIP/7Z/RAR' },
    ],
  },
  {
    group: '知识矿藏', groupKey: 'home.g.lookup', noteKey: 'home.note.lookup',
    items: [
      { to: '/dictionary', icon: 'bi-book', titleKey: 'home.t.dict', descKey: 'home.d.dict', title: '离线词典', desc: 'CC-CEDICT 汉英词库在浏览器内建索引，汉字/拼音/首字母/释义检索，纯本地' },
      { to: '/grammar?ws=en', icon: 'bi-journal-code', titleKey: 'home.t.grammarWorkbench', descKey: 'home.d.grammarWorkbench', title: '语法工作台', desc: '英语语法 + 汉语语法 + 古汉语，三个工作台共 15 个工位，16 时态矩阵到虚词句式与闯关测验，纯本地' },
      { to: '/grammar?ws=zh', icon: 'bi-type', titleKey: 'home.t.zhGrammarWorkbench', descKey: 'home.d.zhGrammarWorkbench', title: '汉语语法工作台', desc: '12 词类 + 10 短语 + 500 词词性速查 + 句子成分与句式 + 复句关联词 + 36 病句 + 17 标点 + 闯关测验，五个工位，纯本地' },
      { to: '/grammar?ws=classical', icon: 'bi-brush', titleKey: 'home.t.guwenWorkbench', descKey: 'home.d.guwenWorkbench', title: '古汉语工作台', desc: '18 虚词 + 20 多义实词 + 18 通假 + 7 类活用 + 7 类句式 + 断句翻译 + 30 条名句与文化常识 + 32 题测验，五个工位，纯本地' },
      { to: '/meter?ws=poem', icon: 'bi-rulers', titleKey: 'home.t.poemMeter', descKey: 'home.d.poemMeter', title: '近体诗格律', desc: '按平水韵 106 韵部逐字校勘平仄、粘对与押韵，指出出律、孤平、三平调' },
      { to: '/meter?ws=ci', icon: 'bi-music-note-list', titleKey: 'home.t.ciMeter', descKey: 'home.d.ciMeter', title: '词牌格律', desc: '按钦定词谱 818 词牌 2475 体逐字校勘，词林正韵 19 部判韵，附带填词助手' },
      { to: '/classics', icon: 'bi-journal-bookmark', titleKey: 'home.t.classics', descKey: 'home.d.classics', title: '诗文精选', desc: '唐诗三百首、宋词三百首、古文观止共 868 篇，本地检索阅读，可导出竖排卡片' },
      { to: '/chants', icon: 'bi-capsule', titleKey: 'home.t.tcmChants', descKey: 'home.d.tcmChants', title: '中医药歌诀', desc: '汤头歌诀、濒湖脉学、药性歌括四百味等八本 1143 条，附遮盖背诵与默写比对' },
      { to: '/bencao', icon: 'bi-flower1', titleKey: 'home.t.bencao', descKey: 'home.d.bencao', title: '本草纲目', desc: '16 部 52 卷 1775 条药条与主治全文，目录树浏览、药名主治检索，全量库可下载离线阅读' },
      { to: '/tcmbooks', icon: 'bi-journal-medical', titleKey: 'home.t.tcmBooks', descKey: 'home.d.tcmBooks', title: '中医医典', desc: '千金要方、外台秘要、内经、伤寒论等九部医典 5954 篇，篇章目录浏览与 Worker 全文检索' },
    ],
  },
  {
    group: '开发者工序', groupKey: 'home.g.dev',
    items: [
      { to: '/text', icon: 'bi-code-slash', titleKey: 'home.t.textTool', descKey: 'home.d.textTool', title: '文本 / 编码工具箱', desc: 'JSON · Base64 · JWT · 正则 · 时间戳 · UUID · 密码 · 摘要' },
      { to: '/svg-tool', icon: 'bi-bounding-box', titleKey: 'home.t.svgTool', descKey: 'home.d.svgTool', title: 'SVG 工具箱', desc: '压缩 / 格式化 / 缩放 / 重着色 / Base64 / 优化，纯本地' },
      { to: '/css-reference', icon: 'bi-palette', titleKey: 'home.t.cssRef', descKey: 'home.d.cssRef', title: 'CSS 属性速查', desc: '选择器 / 布局 / 盒模型 / 视觉 / 文字 / 变换 / 动画' },
    ],
  },
  {
    group: '公众号', groupKey: 'home.g.wechat',
    items: [
      { to: '/wechat-article', icon: 'bi-wechat', titleKey: 'home.t.wechatArticle', descKey: 'home.d.wechatArticle', title: '公众号排版', desc: 'Markdown → 微信兼容内联 HTML，本地排版后一键复制到公众号' },
      { to: '/wechat-search', icon: 'bi-search', titleKey: 'home.t.wechatSearch', descKey: 'home.d.wechatSearch', title: '公众号检索', desc: '按合集或关键词检索公众号文章列表，导出为本地文件（跨域可选自托管桥接）' },
    ],
  },
]

// 工具总数单一事实来源：由 TOOLS 实际条目数推导，不再手工维护文案里的数字。
export const TOOL_COUNT = TOOLS.reduce((n, g) => n + g.items.length, 0)
// 对外宣传统一称「工序数」，与卡片数同源（旧称 TOOL_COUNT 保留兼容）。
export const PROCESS_COUNT = TOOL_COUNT

// R3/R4：卡片的呈现层字段（query 变体、中文标题/描述、i18n key）保留在本文件，
// 而 engine / status / networkPolicy / offlineLevel / resourceIds / workspace 等
// 能力字段统一由 Tool Registry 反查附加，避免第二份硬编码。
// 每张卡的 base path 必能在 Registry 反查到（护栏 D + J 双重守护）。
for (const group of TOOLS) {
  for (const item of group.items) {
    const reg = getByRoute(item.to.split('?')[0])
    if (!reg) continue
    item.toolId = reg.id
    item.workspace = reg.workspace
    item.engine = reg.engine
    item.status = reg.status
    item.networkPolicy = reg.networkPolicy
    item.offlineLevel = reg.offlineLevel
    item.resourceIds = reg.resourceIds
  }
}
