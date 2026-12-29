// e2e 套件清单：唯一事实来源（tests/run.mjs 据此拉起服务、注入环境变量、串行执行）。
//
// 字段：
//   id      标识（--only / --skip 用）
//   file    脚本路径（相对仓库根），保持历史命名 _e2e_*.mjs，不搬家以免破坏贡献者习惯
//   server  'preview'（vite preview 4173，需先 build）| 'dev'（vite dev 5173，脚本内会 import('/src/...')）
//   group   'core'（CI 默认跑）| 'heavy'（慢 / 需特殊内核，本地或夜跑）
//   timeout 单套件超时（ms），超时强杀并记失败
//   desc    CI 输出里展示的说明
import { TOOL_COUNT } from '../src/lib/formats.js'

export const SUITES = [
  // —— core：快、稳，CI 默认跑 ——
  { id: 'ciEnv', file: '_e2e_ci_env.mjs', server: 'preview', group: 'core', timeout: 120000, desc: 'CI 环境自检（CHROME_PATH 注入有效 · 浏览器可启动 · 首页零跨域）' },
  { id: 'i18n', file: '_e2e_i18n.mjs', server: 'preview', group: 'core', timeout: 300000, desc: '多语言 5 语种切换 + 本地化不变量（含首页 47 卡片 / 命令面板 / 本地化搜索）' },
  { id: 'homeTasks', file: '_e2e_home_tasks.mjs', server: 'preview', group: 'core', timeout: 180000, desc: `首页任务化（4 任务卡直达 · ${TOOL_COUNT} 工序折叠 · 命令面板 CTA · 五语 · 零跨域）` },
  { id: 'toolRegistry', file: '_e2e_tool_registry.mjs', server: 'preview', group: 'core', timeout: 180000, desc: 'Tool Registry（命令面板条目=34 · 检索命中 · NAV 派生一致 · 零跨域）' },
  { id: 'resume', file: '_e2e_resume.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '可恢复任务（二级展开 · 键盘可达 · 快照分区 · 设置恢复 · 清空无残留 · 零跨域）' },
  { id: 'layout', file: '_e2e_layout.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '侧栏/顶栏/移动端布局切换 + 汉堡按钮三态 + 命令面板键盘导航' },
  { id: 'features', file: '_e2e_features.mjs', server: 'preview', group: 'core', timeout: 300000, desc: '核心功能端到端冒烟' },
  { id: 'qrcode', file: '_e2e_qrcode.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '二维码生成 / 识别' },
  { id: 'progress', file: '_e2e_progress.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '阶段化进度条' },
  { id: 'doc', file: '_e2e_doc.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '文档转换（Markdown → PDF/HTML）' },
  { id: 'wechat', file: '_e2e_wechat.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '公众号排版（产物结构 · 规范自检 · 多端输出 · 模板/草稿 · 零跨域请求）' },
  { id: 'wechatsearch', file: '_e2e_wechat_search.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '公众号文章检索（合集解析 · 关键词过滤 · 原图改写 · 零跨域请求）' },
  { id: 'appicon', file: '_e2e_app_icon.mjs', server: 'preview', group: 'core', timeout: 180000, desc: 'App 图标生成器（尺寸预设 · 无 alpha 通道 · 裁剪/背景 · ZIP 下载 · 零跨域请求）' },
  { id: 'dictionary', file: '_e2e_dictionary.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '离线词典（词库装载 · 五种检索 · 展开复制 · 首页卡片 · 零跨域请求）' },
  { id: 'tcmchants', file: '_e2e_tcm_chants.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '中医药歌诀（八书浏览 · 检索高亮 · 挖空/首字/默写背诵 · 已会进度 · 五语言免责声明）' },
  { id: 'bencao', file: '_e2e_bencao.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '本草纲目（17 组目录树 · 索引摘要 · 全量库下载/删除 · 分节导航 · 全文检索 · 双语免责声明）' },
  { id: 'tcmbooks', file: '_e2e_tcm_books.mjs', server: 'preview', group: 'core', timeout: 300000, desc: '方书与医经（九书 tab · 卷篇目录 · 全量库下载/删除 · Worker 全文检索 · 命中打开 · 双语免责声明）' },
  { id: 'classicsfull', file: '_e2e_classics_full.mjs', server: 'preview', group: 'core', timeout: 300000, desc: '诗文全量库（HTML 回退诊断 · 46 分片下载/删除 · Worker 全文检索 · 篇目阅读）' },
  { id: 'mediafetch', file: '_e2e_media_fetch.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '媒体获取（直链解析 · 桥接拼接 · 空输入拦截 · 合并门槛 · 首页卡片 · 零外发请求）' },
  { id: 'batch', file: '_e2e_batch.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '批处理队列' },
  { id: 'batchCrop', file: '_e2e_batch_crop.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '批量裁剪（比例预设 · 预览墙画框 · 1:1 裁剪闭环 · ZIP · 零跨域）' },
  { id: 'batchCropManual', file: '_e2e_batch_crop_manual.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '批量裁剪手动框选（拖框→产物全红，验证手动框真实裁剪非中心）' },
  { id: 'batchCropInset', file: '_e2e_batch_crop_inset.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '批量裁剪同源比例留边 + 框外拖新框（A 默认框90% · B 框外重新画框生效）' },
  { id: 'imagepro', file: '_e2e_imagepro.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '音视频进阶（GIF/抽帧/裁剪）' },
  { id: 'offline', file: '_e2e_offline.mjs', server: 'preview', group: 'core', timeout: 300000, desc: '离线内核预缓存' },
  { id: 'videoPrivacy', file: '_e2e_video_privacy.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '视频隐私清理页（可视化选区 · L3 工作流级门控：开源版锁定且零模型请求 · 零跨域）' },
  { id: 'docUnlock', file: '_e2e_doc_unlock.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '本地密码恢复工作台（页面加载 · 工具注册 · 五语 · 纸锁移除 · 恢复引擎 API · 零跨域）' },
  { id: 'docUnlockRecover', file: '_e2e_doc_unlock_recover.mjs', server: 'dev', group: 'core', timeout: 240000, desc: '文档解锁真实恢复闭环（浏览器内多核 Worker 恢复 AES-ZIP 弱口令 · 零跨域）' },

  { id: 'zipCompress', file: '_e2e_zip_compress.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '压缩页（文件+文件夹混选 · 拖入文件夹递归展开 · 多次累积去重 · 自定义输出名 · 零跨域）' },
  { id: 'newtab', file: '_e2e_newtab.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '多标签页并行（命令面板 ⌘↵/↗ 与导航 ⌘+点击走同源新标签 · 普通点击回归 · 零跨域）' },
  { id: 'taskCenter', file: '_e2e_task_center.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '后台任务中心（加入队列 · 切页不中断 · 进度/下载 · 清空 · 刷新即清空 · 五语 · 零跨域）' },
  { id: 'seo', file: '_e2e_seo.mjs', server: 'preview', group: 'core', timeout: 180000, desc: 'SEO（逐路由静态 HTML · robots/sitemap/llms · 运行时 TDK/canonical/JSON-LD · 旧 #/ 兼容）' },
  { id: 'grammarWorkbench', file: '_e2e_grammar_workbench.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '英语语法工作台（五工位 · 16 时态矩阵五层讲解 · 变位/反查 · 术语/句型/测验 · 首页 1 卡 · SEO · 移动端 375px · 零跨域）' },
  { id: 'zhGrammarWorkbench', file: '_e2e_zh_grammar_workbench.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '汉语语法工作台（五工位 · 词类/短语/量词查词 · 成分标注与缩句 · 关联词配对 · 病句与扫描器 · 标点/测验 · 首页 1 卡 · SEO · 移动端）' },
  { id: 'classicalChinese', file: '_e2e_classical_chinese_workbench.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '古汉语工作台（五工位 · 虚词/实词/通假/古今异义查词 · 活用句式 · 断句翻译 · 名句文化 · 测验 · 首页 1 卡 · SEO · 移动端）' },

  { id: 'shareP2P', file: '_e2e_share_p2p.mjs', server: 'preview', group: 'core', timeout: 180000, desc: 'P2P 分享（压缩邀请码 · 二维码 · 同机双标签自动握手应答 · 零跨域）' },
  { id: 'mobileNav', file: '_e2e_mobile_nav.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '移动端与多视口底线（320–1920 零溢出 · 底栏归属 · 16px/44px · 滚动恢复 · 404 · Bottom Sheet）' },
  { id: 'smartDrop', file: '_e2e_smart_drop.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '首页智能拖放（6 类推荐命中 · 混合分组 · 暂存填入目标视图）' },
  { id: 'skeletons', file: '_e2e_skeletons.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '三套骨架（A 两栏与参数抽屉 · B 铺满与分段切换 · C 目录/正文/行高/阅读工具条）' },
  { id: 'platformUpgrades', file: '_e2e_platform_upgrades.mjs', server: 'preview', group: 'core', timeout: 180000, desc: '平台升级（图片工坊七模式 · 批处理输出格式/投递任务中心/NextSteps · 零跨域）' },
  { id: 'pdfPrivacy', file: '_e2e_pdf_privacy.mjs', server: 'dev', group: 'core', timeout: 240000, desc: 'PDF 清元数据 + AES-256 加密（字节级清理断言 · qpdf 加密往返/错密码/权限锁 · UI 冒烟）' },
  { id: 'pdfm4', file: '_e2e_pdf_m4.mjs', server: 'dev', group: 'core', timeout: 240000, desc: 'M4 二批（PDF 签名拖放 · A4/4×6 拼版 · 证件照预设导出 · 永久涂黑文字层与像素断言）' },
  { id: 'office', file: '_e2e_office.mjs', server: 'dev', group: 'core', timeout: 180000, desc: 'Office 清元数据 + 提取内嵌图片（置空不删条目 · 媒体清单/跳过 · 手机无溢出）' },
  { id: 'uiFixes', file: '_e2e_ui_fixes.mjs', server: 'preview', group: 'core', timeout: 180000, desc: 'UI 修复回归（CSS 弹层居中 · 公众号整页滚动/预览 · 媒体转换预览 · 图标裁剪/透明底）' },
  { id: 'followup', file: '_e2e_followup.mjs', server: 'preview', group: 'core', timeout: 240000, desc: '三项收尾（H-05 工作台 KeepAlive 与不回顶 · 22 页 DropZone 受控接入 · 歌诀清空进度确认）' },
  { id: 'ux', file: '_e2e_ux.mjs', server: 'preview', group: 'core', timeout: 240000, desc: 'UX 批次 1/3（确认与撤销 · 已选文件卡 · 手机主按钮 · 全局下载 toast · 公众号折叠/更多导出/全屏/草稿确认）' },
  { id: 'reader', file: '_e2e_reader_v2.mjs', server: 'preview', group: 'core', timeout: 300000, desc: '阅读器 v2（吸顶工具条 · 目录抽屉 · Aa 面板与主题持久化 · 进度续读 · 快捷键 · 无障碍 · 划线笔记）' },
  { id: 'trust', file: '_e2e_trust.mjs', server: 'preview', group: 'core', timeout: 180000, desc: 'CSP/COOP/COEP 响应头 · 外置首帧主题脚本 · 核心页零跨源 · 无 CSP 拦截' },
  // —— heavy：慢 / 需特殊内核（ffmpeg 多线程、Tesseract OCR、大文件），本地或夜跑 ——
  { id: 'archive', file: '_e2e.mjs', server: 'dev', group: 'heavy', timeout: 900000, desc: '全引擎自检聚合（zip/tar/7z/ffmpeg/ocr…）' },
  { id: 'selftest', file: '_e2e_selftest.mjs', server: 'dev', group: 'heavy', timeout: 900000, desc: '页面自检面板全模块' },
  { id: 'ocr', file: '_e2e_ocr.mjs', server: 'preview', group: 'heavy', timeout: 600000, desc: 'OCR 图片转文字（Tesseract WASM）' },
  { id: 'largefile', file: '_e2e_largefile.mjs', server: 'preview', group: 'heavy', timeout: 600000, desc: '大文件分块 IO / 内存门禁' },
  { id: 'media', file: '_e2e_media.mjs', server: 'dev', group: 'heavy', timeout: 300000, desc: 'ffmpeg 媒体内核（单线程）+ 已补全断言' },
  { id: 'media2', file: '_e2e_media2.mjs', server: 'dev', group: 'heavy', timeout: 300000, desc: 'ffmpeg 媒体内核（多线程）' },
  { id: 'image', file: '_e2e_image.mjs', server: 'dev', group: 'heavy', timeout: 300000, desc: '图片压缩/格式转换内核' },
  { id: 'image_component', file: '_e2e_image_component.mjs', server: 'dev', group: 'heavy', timeout: 240000, desc: '图片组件 UI 交互' },
]
