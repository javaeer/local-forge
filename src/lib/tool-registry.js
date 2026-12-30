// LocalForge Tool Registry —— 工具事实来源（权威层）。
//
// 设计原则（对应《施工图-Tool Registry渐进迁移》R1/R2）：
//   1. 不新建第二套独立对象：以「真实路由」为工具实体（35 条），nav.js / router /
//      CommandPalette / offline 面板逐步由本模块派生或校验，而不是各存一份。
//   2. 首页 55 张卡是这些路由的 query 变体呈现（见 formats.js），卡数 > 路由数属正常；
//      一致性由护栏断言 J 校验（每张卡的 base path 必须能在 Registry 反查到）。
//   3. 零依赖：本模块不 import i18n / nav / formats，避免循环依赖；翻译由消费方按 key 完成。
//
// 字段（14 项，TOOL_FIELDS）：id, route, title, titleKey, descKey, icon, workspace,
// keywords, status, engine, networkPolicy, offlineLevel, resourceIds, supportedBrowsers。
// 额外兼容字段：path（= route，供命令面板/导航直接消费）、short / shortKey（导航短名）。
//
// status 取值：'stable' | 'beta' | 'pro'。
//   - 'stable' / 'beta'：开源版工具（当前 35 条均为 stable/beta）。
//   - 'pro'：为私有 Pro 版预留的标记。私有版可按同样 14 字段结构注册 Pro 工具，
//     标记 status:'pro' 后用 isProTool() 识别；开源版不注册任何 pro 工具，
//     功能门默认实现见 src/lib/pro-gate.js（替换该文件即可接入授权）。

export const TOOL_FIELDS = [
  'id', 'route', 'title', 'titleKey', 'descKey', 'icon', 'workspace',
  'keywords', 'status', 'engine', 'networkPolicy', 'offlineLevel',
  'resourceIds', 'supportedBrowsers',
]

// 分组顺序与中文名：由 workspace 派生 groupKey('group.'+workspace) 与 group 中文值。
// 顺序保持与原 nav.js 的 NAV_GROUPS 完全一致，避免侧栏顺序漂移。
export const WORKSPACE_ORDER = [
  'common', 'archive', 'media', 'image', 'pdf', 'office',
  'qr', 'verify', 'share', 'lookup', 'dev', 'wechat', 'about',
]
export const GROUP_ZH = {
  common: '常用', archive: '压缩 / 归档', media: '媒体', image: '图片', pdf: 'PDF',
  office: 'Office',
  qr: '二维码 / 识别', verify: '校验 / 隐私', share: '分享 / 安全',
  lookup: '知识矿藏', dev: '开发者工序', wechat: '公众号', about: '关于',
}

const ALL_BROWSERS = ['chromium', 'firefox', 'safari', 'edge']

// 35 条真实路由，每行一条（护栏 J 按行静态解析，务必保持单行且 14 字段齐全）。
// title/keywords/short 保留原 nav.js 中文值（回退与命令面板匹配用）；i18n 显示走 titleKey。
export const RAW_TOOLS = [
  { id: 'home', route: '/', path: '/', workspace: 'common', title: '首页', titleKey: 'nav.home', descKey: '', short: '', shortKey: '', icon: 'bi-house', keywords: 'home 首页 开始', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'media-fetch', route: '/media-fetch', path: '/media-fetch', workspace: 'media', title: '媒体获取', titleKey: 'nav.mediaFetch', descKey: 'home.d.mediaFetch', short: '获取', shortKey: 'nav.mediaFetchShort', icon: 'bi-cloud-download', keywords: '媒体 获取 拉取 直链 m3u8 分片 合并 桥接 跨域 音视频 下载', status: 'beta', engine: 'pure-js', networkPolicy: 'optional-bridge', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'image-convert', route: '/image-convert', path: '/image-convert', workspace: 'image', title: '图片工具', titleKey: 'nav.imageConvert', descKey: 'home.d.imgConvert', short: '图片', shortKey: 'nav.imageConvertShort', icon: 'bi-image', keywords: '图片 格式 转换 png jpg webp avif 压缩 量化', status: 'stable', engine: 'browser', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'image-crop', route: '/image-crop', path: '/image-crop', workspace: 'image', title: '裁剪图片', titleKey: 'nav.imgCrop', descKey: 'home.d.imgCrop', short: '', shortKey: '', icon: 'bi-crop', keywords: '图片 裁剪 crop 比例 1:1 头像 截取 智能 锚点', status: 'stable', engine: 'browser', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'image-watermark', route: '/image-watermark', path: '/image-watermark', workspace: 'image', title: '图片加水印', titleKey: 'nav.imgWatermark', descKey: 'home.d.imgWatermark', short: '', shortKey: '', icon: 'bi-droplet', keywords: '图片 水印 watermark 文字 位置 透明度 平铺', status: 'stable', engine: 'browser', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'image-resize', route: '/image-resize', path: '/image-resize', workspace: 'image', title: '调整图片尺寸', titleKey: 'nav.imgResize', descKey: 'home.d.imgResize', short: '', shortKey: '', icon: 'bi-aspect-ratio', keywords: '图片 尺寸 调整 缩放 resize 最长边 像素', status: 'stable', engine: 'browser', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'image-idphoto', route: '/image-idphoto', path: '/image-idphoto', workspace: 'image', title: '证件照', titleKey: 'nav.imgIdPhoto', descKey: 'home.d.imgIdPhoto', short: '', shortKey: '', icon: 'bi-person-badge', keywords: '证件照 一寸 二寸 签证 295x413 300dpi 裁剪 照片 idphoto', status: 'stable', engine: 'browser', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'app-icon', route: '/app-icon', path: '/app-icon', workspace: 'image', title: 'App 图标生成器', titleKey: 'nav.appIcon', descKey: 'home.d.appIcon', short: 'App 图标', shortKey: 'nav.appIconShort', icon: 'bi-app-indicator', keywords: 'app 图标 icon logo 尺寸 appstore googleplay ios android 1024 512 上架 素材', status: 'stable', engine: 'browser', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'batch', route: '/batch', path: '/batch', workspace: 'common', title: '批处理工作台', titleKey: 'nav.batch', descKey: '', short: '批量', shortKey: 'nav.batchShort', icon: 'bi-list-task', keywords: '批量 队列 多文件 批处理 压缩 转换 预设 任务中心', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-sign', route: '/pdf-sign', path: '/pdf-sign', workspace: 'pdf', title: 'PDF 签名', titleKey: 'nav.pdfSign', descKey: 'home.d.pdfSign', short: '', shortKey: '', icon: 'bi-pen', keywords: 'pdf 签名 sign 手写 图片 盖章 电子签 叠加 落款', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-redact', route: '/pdf-redact', path: '/pdf-redact', workspace: 'pdf', title: 'PDF 永久涂黑', titleKey: 'nav.pdfRedact', descKey: 'home.d.pdfRedact', short: '', shortKey: '', icon: 'bi-eye-slash', keywords: 'pdf 涂黑 redact 打码 脱敏 遮蔽 隐私 黑框 删除敏感信息', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-impose', route: '/pdf-impose', path: '/pdf-impose', workspace: 'pdf', title: 'PDF 拼版打印', titleKey: 'nav.pdfImpose', descKey: 'home.d.pdfImpose', short: '', shortKey: '', icon: 'bi-grid-3x3', keywords: 'pdf 拼版 打印 排版 a4 4x6 相纸 多图 一页多图', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'office-slim', route: '/office-slim', path: '/office-slim', workspace: 'office', title: 'Office 图片瘦身', titleKey: 'nav.officeSlim', descKey: 'home.d.officeSlim', short: '', shortKey: '', icon: 'bi-image', keywords: 'office word excel ppt docx xlsx pptx 图片 内嵌 压缩 瘦身 jpeg media', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'office-table', route: '/office-table', path: '/office-table', workspace: 'office', title: 'Office 表格互转', titleKey: 'nav.officeTable', descKey: 'home.d.officeTable', short: '', shortKey: '', icon: 'bi-table', keywords: 'office 表格 xlsx csv tsv json 互转 转换 excel 数据 表头', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'qr-code', route: '/qr-code', path: '/qr-code', workspace: 'qr', title: '二维码工具箱', titleKey: 'nav.qrCode', descKey: 'home.d.qrGen', short: '二维码', shortKey: 'nav.qrCodeShort', icon: 'bi-qr-code', keywords: '二维码 条码 生成 识别 扫码 wifi 名片', status: 'stable', engine: 'zxing', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'ocr', route: '/ocr', path: '/ocr', workspace: 'qr', title: 'OCR 文字识别', titleKey: 'nav.ocr', descKey: 'home.d.ocrImage', short: 'OCR', shortKey: 'nav.ocrShort', icon: 'bi-card-text', keywords: 'ocr 识别 文字 扫描件 图片转文字 tesseract', status: 'stable', engine: 'tesseract', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['ocr', 'ocr-lang'], supportedBrowsers: ALL_BROWSERS },
  { id: 'hash', route: '/hash', path: '/hash', workspace: 'verify', title: '文件哈希校验', titleKey: 'nav.hash', descKey: 'home.d.hashCheck', short: '哈希', shortKey: 'nav.hashShort', icon: 'bi-shield-check', keywords: '哈希 hash md5 sha256 crc32 blake3 校验 重复 查重', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'exif', route: '/exif', path: '/exif', workspace: 'verify', title: '照片隐私清理', titleKey: 'nav.exif', descKey: 'home.d.exifClean', short: '', shortKey: '', icon: 'bi-eraser', keywords: 'exif 隐私 gps 定位 清理 元数据 照片', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'video-privacy', route: '/video-privacy', path: '/video-privacy', workspace: 'verify', title: '视频隐私清理', titleKey: 'nav.videoPrivacy', descKey: 'home.d.videoPrivacy', short: '视频隐私', shortKey: 'nav.videoPrivacyShort', icon: 'bi-shield-lock', keywords: '视频 隐私 gps 定位 元数据 打码 马赛克 模糊 黑框 声音 静音 变声 exif ffmpeg', status: 'stable', engine: 'ffmpeg', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['media', 'media-st', 'mediapipe'], supportedBrowsers: ALL_BROWSERS },
  { id: 'text', route: '/text', path: '/text', workspace: 'dev', title: '文本 / 编码工具箱', titleKey: 'nav.text', descKey: 'home.d.textTool', short: '', shortKey: '', icon: 'bi-code-slash', keywords: '文本 json base64 jwt 正则 时间戳 uuid 密码 编码', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'doc-convert', route: '/doc-convert', path: '/doc-convert', workspace: 'dev', title: '文档转换', titleKey: 'nav.docConvert', descKey: '', short: '文档', shortKey: 'nav.docConvertShort', icon: 'bi-file-earmark-arrow-down', keywords: 'markdown pdf html 文档 转换 导出 md', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'wechat-article', route: '/wechat-article', path: '/wechat-article', workspace: 'wechat', title: '公众号排版', titleKey: 'nav.wechatArticle', descKey: 'home.d.wechatArticle', short: '公众号', shortKey: 'nav.wechatArticleShort', icon: 'bi-wechat', keywords: 'markdown 微信 公众号 排版 内联样式 剪贴板 刊头 wechat mp 图文', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'wechat-search', route: '/wechat-search', path: '/wechat-search', workspace: 'wechat', title: '公众号检索', titleKey: 'nav.wechatSearch', descKey: '', short: '检索', shortKey: 'nav.wechatSearchShort', icon: 'bi-search', keywords: '公众号 检索 搜索 合集 album 文章列表 导出 冀教版 版本 wechat search', status: 'beta', engine: 'pure-js', networkPolicy: 'optional-bridge', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'svg-tool', route: '/svg-tool', path: '/svg-tool', workspace: 'dev', title: 'SVG 工具箱', titleKey: 'nav.svgTool', descKey: 'home.d.svgTool', short: 'SVG', shortKey: 'nav.svgToolShort', icon: 'bi-bounding-box', keywords: 'svg 压缩 格式化 缩放 重着色 base64 优化 图标 矢量', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'css-reference', route: '/css-reference', path: '/css-reference', workspace: 'dev', title: 'CSS 速查表', titleKey: 'nav.cssReference', descKey: 'home.d.cssRef', short: 'CSS', shortKey: 'nav.cssReferenceShort', icon: 'bi-palette', keywords: 'css 速查 属性 选择器 布局 盒模型 动画 参考', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'dictionary', route: '/dictionary', path: '/dictionary', workspace: 'lookup', title: '离线词典', titleKey: 'nav.dict', descKey: 'home.d.dict', short: '词典', shortKey: 'nav.dictShort', icon: 'bi-book', keywords: '词典 字典 查词 汉字 拼音 部首 释义 dictionary cedict 离线 cc-cedict 新华 英汉', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['dict', 'dict-en'], supportedBrowsers: ALL_BROWSERS },
  { id: 'classics', route: '/classics', path: '/classics', workspace: 'lookup', title: '诗文精选', titleKey: 'nav.classics', descKey: 'home.d.classics', short: '诗文', shortKey: 'nav.classicsShort', icon: 'bi-journal-bookmark', keywords: '唐诗 宋词 古文观止 唐诗三百首 宋词三百首 古诗 古文 选集 竖排 卡片 阅读 检索 名篇 静夜思 春望 岳阳楼记', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['classics', 'classics-full'], supportedBrowsers: ALL_BROWSERS },
  { id: 'chants', route: '/chants', path: '/chants', workspace: 'lookup', title: '中医药歌诀', titleKey: 'nav.tcmChants', descKey: 'home.d.tcmChants', short: '歌诀', shortKey: 'nav.tcmChantsShort', icon: 'bi-capsule', keywords: '中医 中医药 歌诀 汤头歌诀 濒湖脉学 药性歌括四百味 药性赋 医学三字经 长沙方歌括 金匮方歌括 时方歌括 背诵 默写 挖空 方歌 脉诀 tcm medicine mnemonic', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['tcm'], supportedBrowsers: ALL_BROWSERS },
  { id: 'bencao', route: '/bencao', path: '/bencao', workspace: 'lookup', title: '本草纲目', titleKey: 'nav.bencao', descKey: 'home.d.bencao', short: '本草', shortKey: 'nav.bencaoShort', icon: 'bi-flower1', keywords: '本草纲目 李时珍 中药 本草 药物 主治 气味 释名 集解 附方 发明 明代 bencao materia medica li shizhen', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['tcm'], supportedBrowsers: ALL_BROWSERS },
  { id: 'tcmbooks', route: '/tcmbooks', path: '/tcmbooks', workspace: 'lookup', title: '中医医典', titleKey: 'nav.tcmBooks', descKey: 'home.d.tcmBooks', short: '医典', shortKey: 'nav.tcmBooksShort', icon: 'bi-journal-medical', keywords: '中医 医典 方书 医经 千金要方 千金翼方 外台秘要 肘后备急方 黄帝内经 素问 伤寒论 金匮要略 神农本草经 本草备要 孙思邈 张仲景 葛洪 王焘 汪昂 篇章 全文检索 tcm classics', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['tcm'], supportedBrowsers: ALL_BROWSERS },
  { id: 'share-files', route: '/share-files', path: '/share-files', workspace: 'share', title: 'P2P 分享文件', titleKey: 'nav.shareFiles', descKey: 'home.d.p2pShare', short: '', shortKey: '', icon: 'bi-share', keywords: '分享 p2p webrtc 直传 点对点', status: 'stable', engine: 'webrtc', networkPolicy: 'optional-bridge', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'about', route: '/about', path: '/about', workspace: 'about', title: '关于', titleKey: 'nav.about', descKey: '', short: '', shortKey: '', icon: 'bi-info-circle', keywords: 'about 关于 开源 技术栈', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'privacy', route: '/privacy', path: '/privacy', workspace: 'about', title: '隐私协议', titleKey: 'nav.privacy', descKey: '', short: '', shortKey: '', icon: 'bi-shield-lock', keywords: '隐私 privacy 协议 零上传', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'zip-compress', route: '/zip-compress', path: '/zip-compress', workspace: 'archive', title: '压缩为 ZIP', titleKey: 'home.t.zipCompress', descKey: 'home.d.zipCompress', short: '', shortKey: '', icon: 'bi-file-earmark-zip', keywords: 'zip 压缩 打包 加密 分卷 归档 文件夹 deflate 压缩为zip', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'zip-split', route: '/zip-split', path: '/zip-split', workspace: 'archive', title: '拆分 ZIP（分卷）', titleKey: 'home.t.zipSplit', descKey: 'home.d.zipSplit', short: '', shortKey: '', icon: 'bi-scissors', keywords: 'zip 分卷 拆分 split 切割 指定大小 多卷', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'zip-password', route: '/zip-password', path: '/zip-password', workspace: 'archive', title: '密码保护 ZIP', titleKey: 'home.t.zipPassword', descKey: 'home.d.zipPassword', short: '', shortKey: '', icon: 'bi-lock', keywords: 'zip 密码 加密 aes-256 密码保护 加密压缩包', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'zip-extract', route: '/zip-extract', path: '/zip-extract', workspace: 'archive', title: '解压 ZIP', titleKey: 'home.t.zipExtract', descKey: 'home.d.zipExtract', short: '', shortKey: '', icon: 'bi-door-open', keywords: 'zip 解压 解压缩 unzip 提取 条目 下载 加密 zip 分卷', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'archive-merge', route: '/archive-merge', path: '/archive-merge', workspace: 'archive', title: '合并归档', titleKey: 'home.t.archiveMerge', descKey: 'home.d.archiveMerge', short: '', shortKey: '', icon: 'bi-intersect', keywords: '归档 合并 merge 合并压缩包 zip tar 合并归档', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'archive-to-zip', route: '/archive-to-zip', path: '/archive-to-zip', workspace: 'archive', title: '转换归档为 ZIP', titleKey: 'home.t.archiveToZip', descKey: 'home.d.archiveToZip', short: '', shortKey: '', icon: 'bi-arrow-down-up', keywords: '7z rar tar apk 转换 zip 转换归档 格式转换', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'archive-create-tar', route: '/archive-create-tar', path: '/archive-create-tar', workspace: 'archive', title: '创建 TAR', titleKey: 'home.t.tarCreate', descKey: 'home.d.tarCreate', short: '', shortKey: '', icon: 'bi-file-earmark', keywords: '创建 tar 打包 未压缩 ustar 归档 tar', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'archive-create-targz', route: '/archive-create-targz', path: '/archive-create-targz', workspace: 'archive', title: '创建 TAR.GZ', titleKey: 'home.t.targzCreate', descKey: 'home.d.targzCreate', short: '', shortKey: '', icon: 'bi-file-earmark', keywords: '创建 tar.gz tgz gzip 压缩归档', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'archive-extract', route: '/archive-extract', path: '/archive-extract', workspace: 'archive', title: '多格式解压', titleKey: 'home.t.extractMulti', descKey: 'home.d.extractMulti', short: '', shortKey: '', icon: 'bi-archive', keywords: '解压 rar 7z tar iso dng wim apk ipsw 多格式 解压缩 提取', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'archive-repair', route: '/archive-repair', path: '/archive-repair', workspace: 'archive', title: '修复归档', titleKey: 'home.t.archiveRepair', descKey: 'home.d.archiveRepair', short: '', shortKey: '', icon: 'bi-wrench', keywords: '修复 归档 zip 7z rar 损坏 恢复 repair', status: 'stable', engine: 'libarchive', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: ['archive'], supportedBrowsers: ALL_BROWSERS },
  { id: 'password-recovery', route: '/password-recovery', path: '/password-recovery', workspace: 'archive', title: '归档密码找回', titleKey: 'home.t.zipRecover', descKey: 'home.d.zipRecover', short: '', shortKey: '', icon: 'bi-key', keywords: 'zip 密码 找回 恢复 aes 归档密码 遗忘 字典 暴力', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'doc-unlock', route: '/doc-unlock', path: '/doc-unlock', workspace: 'archive', title: '文档解锁', titleKey: 'home.t.docUnlock', descKey: 'home.d.docUnlock', short: '', shortKey: '', icon: 'bi-unlock', keywords: '文档 解锁 移除 密码 保护 office word excel ppt pdf 弱口令', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'media-convert', route: '/media-convert', path: '/media-convert', workspace: 'media', title: '音视频转换', titleKey: 'home.t.mediaConvert', descKey: 'home.d.mediaConvert', short: '', shortKey: '', icon: 'bi-arrow-left-right', keywords: '音视频 转换 mp4 webm mov mp3 wav 格式转换 ffmpeg', status: 'stable', engine: 'ffmpeg', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['media', 'media-st'], supportedBrowsers: ALL_BROWSERS },
  { id: 'media-compress', route: '/media-compress', path: '/media-compress', workspace: 'media', title: '压缩媒体', titleKey: 'home.t.mediaCompress', descKey: 'home.d.mediaCompress', short: '', shortKey: '', icon: 'bi-speedometer2', keywords: '压缩 媒体 视频 降低码率 缩小体积 mp4', status: 'stable', engine: 'ffmpeg', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['media', 'media-st'], supportedBrowsers: ALL_BROWSERS },
  { id: 'media-zip-to-mp3', route: '/media-zip-to-mp3', path: '/media-zip-to-mp3', workspace: 'media', title: 'ZIP → MP3/MP4', titleKey: 'home.t.mediaFromZip', descKey: 'home.d.mediaFromZip', short: '', shortKey: '', icon: 'bi-music-note', keywords: 'zip 提取 媒体 mp3 mp4 压缩包 解压 转换', status: 'stable', engine: 'ffmpeg', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['media', 'media-st'], supportedBrowsers: ALL_BROWSERS },
  { id: 'video-gif', route: '/video-gif', path: '/video-gif', workspace: 'media', title: '视频转 GIF', titleKey: 'home.t.videoGif', descKey: 'home.d.videoGif', short: '', shortKey: '', icon: 'bi-film', keywords: '视频 转 gif 表情包 动图 帧率 宽度', status: 'stable', engine: 'ffmpeg', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['media', 'media-st'], supportedBrowsers: ALL_BROWSERS },
  { id: 'audio-extract', route: '/audio-extract', path: '/audio-extract', workspace: 'media', title: '提取音频', titleKey: 'home.t.audioExtract', descKey: 'home.d.audioExtract', short: '', shortKey: '', icon: 'bi-music-note-beamed', keywords: '提取 音频 音轨 流拷贝 mp3 aac 视频', status: 'stable', engine: 'ffmpeg', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['media', 'media-st'], supportedBrowsers: ALL_BROWSERS },
  { id: 'video-frames', route: '/video-frames', path: '/video-frames', workspace: 'media', title: '视频抽帧', titleKey: 'home.t.videoFrames', descKey: 'home.d.videoFrames', short: '', shortKey: '', icon: 'bi-images', keywords: '视频 抽帧 截图 图片 zip 间隔 导出', status: 'stable', engine: 'ffmpeg', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['media', 'media-st'], supportedBrowsers: ALL_BROWSERS },
  { id: 'video-clip', route: '/video-clip', path: '/video-clip', workspace: 'media', title: '裁剪片段', titleKey: 'home.t.videoClip', descKey: 'home.d.videoClip', short: '', shortKey: '', icon: 'bi-scissors', keywords: '视频 裁剪 片段 截取 时间段 不重编码', status: 'stable', engine: 'ffmpeg', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['media', 'media-st'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-compress', route: '/pdf-compress', path: '/pdf-compress', workspace: 'pdf', title: '压缩 PDF', titleKey: 'home.t.pdfCompress', descKey: 'home.d.pdfCompress', short: '', shortKey: '', icon: 'bi-file-earmark-pdf', keywords: 'pdf 压缩 减小体积 重压缩 图像 pdf压缩', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-preview', route: '/pdf-preview', path: '/pdf-preview', workspace: 'pdf', title: '预览 PDF', titleKey: 'home.t.pdfPreview', descKey: 'home.d.pdfPreview', short: '', shortKey: '', icon: 'bi-eye', keywords: 'pdf 预览 查看 逐页 渲染 阅读', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-merge', route: '/pdf-merge', path: '/pdf-merge', workspace: 'pdf', title: '合并 PDF', titleKey: 'home.t.pdfMerge', descKey: 'home.d.pdfMerge', short: '', shortKey: '', icon: 'bi-intersect', keywords: 'pdf 合并 拼接 多个 pdf 合并为一个', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-split', route: '/pdf-split', path: '/pdf-split', workspace: 'pdf', title: '拆分 PDF', titleKey: 'home.t.pdfSplit', descKey: 'home.d.pdfSplit', short: '', shortKey: '', icon: 'bi-scissors', keywords: 'pdf 拆分 分割 每页 独立 pdf 拆分', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-clean-meta', route: '/pdf-clean-meta', path: '/pdf-clean-meta', workspace: 'pdf', title: '清除 PDF 元数据', titleKey: 'home.t.pdfCleanMeta', descKey: 'home.d.pdfCleanMeta', short: '', shortKey: '', icon: 'bi-shield-slash', keywords: 'pdf 元数据 清除 隐私 标题 作者 关键词 xmp 清理', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-encrypt', route: '/pdf-encrypt', path: '/pdf-encrypt', workspace: 'pdf', title: '加密 PDF（AES-256）', titleKey: 'home.t.pdfEncrypt', descKey: 'home.d.pdfEncrypt', short: '', shortKey: '', icon: 'bi-lock', keywords: 'pdf 加密 aes-256 密码 权限 打印 复制 编辑 qpdf', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-img2pdf', route: '/pdf-img2pdf', path: '/pdf-img2pdf', workspace: 'pdf', title: '图片转 PDF', titleKey: 'home.t.img2pdf', descKey: 'home.d.img2pdf', short: '', shortKey: '', icon: 'bi-images', keywords: '图片 转 pdf 多张 合成 a4 截图 照片 转pdf', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-to-img', route: '/pdf-to-img', path: '/pdf-to-img', workspace: 'pdf', title: 'PDF 转图片', titleKey: 'home.t.pdf2img', descKey: 'home.d.pdf2img', short: '', shortKey: '', icon: 'bi-file-earmark-image', keywords: 'pdf 转 图片 png jpg zip 逐页 导出 转图片', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-stamp', route: '/pdf-stamp', path: '/pdf-stamp', workspace: 'pdf', title: 'PDF 加中文水印', titleKey: 'home.t.pdfStamp', descKey: 'home.d.pdfStamp', short: '', shortKey: '', icon: 'bi-droplet', keywords: 'pdf 水印 中文 页码 平铺 添加水印 盖章', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'pdf-organize', route: '/pdf-organize', path: '/pdf-organize', workspace: 'pdf', title: 'PDF 提取文本', titleKey: 'home.t.pdfText', descKey: 'home.d.pdfText', short: '', shortKey: '', icon: 'bi-fonts', keywords: 'pdf 提取文本 旋转 删页 元数据 编辑 整册 排序 组织', status: 'stable', engine: 'pdfjs', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: ['pdf'], supportedBrowsers: ALL_BROWSERS },
  { id: 'office-clean', route: '/office-clean', path: '/office-clean', workspace: 'office', title: '清除 Office 元数据', titleKey: 'home.t.officeClean', descKey: 'home.d.officeClean', short: '', shortKey: '', icon: 'bi-shield-slash', keywords: 'office 元数据 清除 docx xlsx pptx 作者 公司 属性 清理', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'office-media', route: '/office-media', path: '/office-media', workspace: 'office', title: '提取 Office 内嵌图片', titleKey: 'home.t.officeMedia', descKey: 'home.d.officeMedia', short: '', shortKey: '', icon: 'bi-images', keywords: 'office 提取 图片 内嵌 docx xlsx pptx media zip 下载', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'image-compress', route: '/image-compress', path: '/image-compress', workspace: 'image', title: '压缩图片', titleKey: 'home.t.imgCompress', descKey: 'home.d.imgCompress', short: '', shortKey: '', icon: 'bi-badge-ad', keywords: '图片 压缩 缩小体积 png jpg webp avif 有损 目标 kb', status: 'stable', engine: 'browser', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'image-view', route: '/image-view', path: '/image-view', workspace: 'image', title: '查看图片', titleKey: 'home.t.imgView', descKey: 'home.d.imgView', short: '', shortKey: '', icon: 'bi-eye', keywords: '查看 图片 预览 本地 浏览 图库', status: 'stable', engine: 'browser', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'qr-decode', route: '/qr-decode', path: '/qr-decode', workspace: 'qr', title: '识别二维码', titleKey: 'home.t.qrDecode', descKey: 'home.d.qrDecode', short: '', shortKey: '', icon: 'bi-upc-scan', keywords: '二维码 识别 解码 扫码 摄像头 zxing 图片识别', status: 'stable', engine: 'zxing', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'qr-batch', route: '/qr-batch', path: '/qr-batch', workspace: 'qr', title: '批量生成二维码', titleKey: 'home.t.qrBatch', descKey: 'home.d.qrBatch', short: '', shortKey: '', icon: 'bi-collection', keywords: '批量 生成 二维码 zip 多行 批量生成', status: 'stable', engine: 'zxing', networkPolicy: 'local-only', offlineLevel: 'cached', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'ocr-pdf', route: '/ocr-pdf', path: '/ocr-pdf', workspace: 'qr', title: '扫描版 PDF 识别', titleKey: 'home.t.ocrPdf', descKey: 'home.d.ocrPdf', short: '', shortKey: '', icon: 'bi-file-earmark-text', keywords: '扫描版 pdf ocr 识别 逐页 页码范围 提取文字 tesseract', status: 'stable', engine: 'tesseract', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['ocr', 'ocr-lang'], supportedBrowsers: ALL_BROWSERS },
  { id: 'dup-files', route: '/dup-files', path: '/dup-files', workspace: 'verify', title: '重复文件查找', titleKey: 'home.t.dupFind', descKey: 'home.d.dupFind', short: '', shortKey: '', icon: 'bi-copy', keywords: '重复文件 查找 查重 sha-256 冗余 相同 去重', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'poem-meter', route: '/poem-meter', path: '/poem-meter', workspace: 'lookup', title: '近体诗格律', titleKey: 'home.t.poemMeter', descKey: 'home.d.poemMeter', short: '', shortKey: '', icon: 'bi-rulers', keywords: '近体诗 格律 平仄 押韵 平水韵 绝句 律诗 粘对 孤平 三平调 拗救', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['classics', 'classics-full'], supportedBrowsers: ALL_BROWSERS },
  { id: 'ci-meter', route: '/ci-meter', path: '/ci-meter', workspace: 'lookup', title: '词牌格律', titleKey: 'home.t.ciMeter', descKey: 'home.d.ciMeter', short: '', shortKey: '', icon: 'bi-music-note-list', keywords: '词牌 格律 词谱 钦定词谱 词林正韵 填词 校勘 818 词牌', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'full-library-required', resourceIds: ['classics', 'classics-full'], supportedBrowsers: ALL_BROWSERS },
  { id: 'grammar-en', route: '/grammar-en', path: '/grammar-en', workspace: 'lookup', title: '语法工作台', titleKey: 'home.t.grammarWorkbench', descKey: 'home.d.grammarWorkbench', short: '', shortKey: '', icon: 'bi-journal-code', keywords: '英语 语法 时态 16 时态 变位 不规则动词 术语 句型 测验', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'grammar-zh', route: '/grammar-zh', path: '/grammar-zh', workspace: 'lookup', title: '汉语语法工作台', titleKey: 'home.t.zhGrammarWorkbench', descKey: 'home.d.zhGrammarWorkbench', short: '', shortKey: '', icon: 'bi-type', keywords: '汉语 语法 词类 短语 词性 句子成分 复句 病句 标点 测验', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
  { id: 'grammar-classical', route: '/grammar-classical', path: '/grammar-classical', workspace: 'lookup', title: '古汉语工作台', titleKey: 'home.t.guwenWorkbench', descKey: 'home.d.guwenWorkbench', short: '', shortKey: '', icon: 'bi-brush', keywords: '古汉语 文言 虚词 实词 通假 活用 句式 断句 翻译 文化常识', status: 'stable', engine: 'pure-js', networkPolicy: 'local-only', offlineLevel: 'core', resourceIds: [], supportedBrowsers: ALL_BROWSERS },
]

// 派生兼容字段：group / groupKey 由 workspace 推导，避免第二份中文映射。
function decorate(r) {
  return { ...r, group: GROUP_ZH[r.workspace] || r.workspace, groupKey: 'group.' + r.workspace }
}

export const TOOLS_REGISTRY = RAW_TOOLS.map(decorate)

// 一级导航（首页）不属于任何分类：它不参与分类工具列表与分类总览页。
// 仍留在 Registry 内（一致性校验 J 用真实路由反查卡片，SEO 也需要首页条目）。
export const PRIMARY_ROUTES = ['/']
export function isPrimaryRoute(route) {
  return PRIMARY_ROUTES.includes(String(route || '').split('?')[0])
}

const BY_ID = new Map(TOOLS_REGISTRY.map((t) => [t.id, t]))
const BY_ROUTE = new Map(TOOLS_REGISTRY.map((t) => [t.route, t]))

export function allTools() { return TOOLS_REGISTRY }

// 私有化接缝：识别 Pro 工具（status === 'pro'）。
// 开源版当前无 pro 工具，恒返回空数组；私有版注册 Pro 工具后可据此分组/门控。
export function isProTool(t) { return !!(t && t.status === 'pro') }
export function proTools() { return TOOLS_REGISTRY.filter(isProTool) }
export function freeTools() { return TOOLS_REGISTRY.filter((t) => !isProTool(t)) }

export function getTool(idOrRoute) {
  return BY_ID.get(idOrRoute) || BY_ROUTE.get(idOrRoute) || null
}
export function getByRoute(route) { return BY_ROUTE.get(route) || null }
export function toolsByWorkspace(workspace) {
  return TOOLS_REGISTRY.filter((t) => t.workspace === workspace)
}
export function navGroups() {
  // 返回中文分组名（与 NAV[].group 一致），顺序按 WORKSPACE_ORDER。
  return WORKSPACE_ORDER
    .filter((w) => TOOLS_REGISTRY.some((t) => t.workspace === w))
    .map((w) => GROUP_ZH[w])
}

// NAV 兼容视图（供 nav.js 直接再导出）：字段与原 nav.js 逐一对齐。
export const NAV_VIEW = TOOLS_REGISTRY.map((t) => ({
  path: t.route, title: t.title, short: t.short || '', titleKey: t.titleKey,
  shortKey: t.shortKey || '', icon: t.icon, group: t.group, groupKey: t.groupKey,
  keywords: t.keywords,
}))

// 命令面板检索：从 Registry 派生，不再单独维护 NAV 检索索引。
// labelOf(record) 由调用方注入当前语言的标题/分组名，保证非中文界面也能按屏幕文字搜到。
export function searchTools(query, labelOf = () => '') {
  const q = (query || '').trim().toLowerCase()
  if (!q) return TOOLS_REGISTRY
  const terms = q.split(/\s+/)
  return TOOLS_REGISTRY
    .map((r) => {
      const extra = labelOf(r) || ''
      const hay = [r.title, r.short || '', r.titleKey, r.keywords || '', r.group, r.route, extra]
        .join(' ').toLowerCase()
      for (const term of terms) if (!hay.includes(term)) return null
      let score = 0
      for (const term of terms) {
        if ((r.title || '').toLowerCase().includes(term)) score += 3
        if (extra.toLowerCase().includes(term)) score += 3
        if ((r.keywords || '').toLowerCase().includes(term)) score += 1
      }
      return { ...r, score }
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
}

// 运行时校验（供测试/控制台自检）：14 字段齐全、id/route 唯一、resourceIds 合法。
export function validateRegistry(validResourceIds = null) {
  const errors = []
  const ids = new Set(), routes = new Set()
  for (const t of TOOLS_REGISTRY) {
    for (const f of TOOL_FIELDS) {
      if (!(f in t)) { errors.push(`${t.id}: 缺字段 ${f}`); continue }
      if (f !== 'resourceIds' && f !== 'supportedBrowsers' && typeof t[f] !== 'string') {
        errors.push(`${t.id}: 字段 ${f} 非字符串`)
      }
    }
    if (ids.has(t.id)) errors.push(`重复 id：${t.id}`)
    ids.add(t.id)
    if (routes.has(t.route)) errors.push(`重复 route：${t.route}`)
    routes.add(t.route)
    if (validResourceIds) {
      for (const rid of t.resourceIds) {
        if (!validResourceIds.includes(rid)) errors.push(`${t.id}: 未知资源 ${rid}`)
      }
    }
  }
  return errors
}

// ---------- 统一分类表（平行分类，唯一事实来源） ----------
// 由 WORKSPACE_ORDER / GROUP_ZH 派生，不另起第二套分类命名；首页 13 类直接铺平，不再设一级空间。
export const CATEGORY_ICONS = {
  common: 'bi-grid-1x2', archive: 'bi-file-earmark-zip', media: 'bi-camera-video',
  image: 'bi-image', pdf: 'bi-file-earmark-pdf', qr: 'bi-qr-code',
  verify: 'bi-shield-check', share: 'bi-share', lookup: 'bi-book',
  dev: 'bi-code-slash', wechat: 'bi-wechat', about: 'bi-info-circle',
}
export const CATEGORIES = WORKSPACE_ORDER
  .filter((w) => TOOLS_REGISTRY.some((t) => t.workspace === w))
  .map((w, order) => ({
    id: w,
    icon: CATEGORY_ICONS[w] || 'bi-collection',
    order,
    titleKey: 'group.' + w,
    routes: TOOLS_REGISTRY.filter((t) => t.workspace === w && !isPrimaryRoute(t.route)).map((t) => t.route),
  }))

export function categoryOfRoute(route) {
  if (isPrimaryRoute(route)) return ''
  const r = getByRoute((route || '').split('?')[0])
  return r ? r.workspace : ''
}
