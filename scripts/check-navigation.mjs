// 导航体系护栏：守住「F1 无侧栏直达 / 无一级空间 / 唯一搜索 / 右上固定顺序 / 3 格底栏 / 双版 PRO 分策」。
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(join(root, p), 'utf8')
const isPro = fs.existsSync(join(root, 'src/pro'))
const app = read('src/App.vue')
const home = read('src/views/Home.vue')
const me = read('src/views/MeView.vue')
const theme = read('src/lib/theme.js')
const registry = read('src/lib/tool-registry.js')
const nav = read('src/lib/nav.js')
const css = read('src/styles/main.css')
const shell = read('src/lib/i18n.shell.js')

const problems = []
const ok = (label, cond, detail = '') => {
  if (!cond) problems.push(`${label}${detail ? ' — ' + detail : ''}`)
}

// 1) 旧布局残留
ok('theme.js 不得残留 lf-layout / setLayout / currentLayout',
  !/lf-layout|setLayout|currentLayout/.test(theme))
ok('App.vue 不得残留旧外壳（layout-toggle / layout-topbar / TOP_QUICK / lf-layout / tb-nav / nav-toggle）',
  !/layout-toggle|layout-topbar|TOP_QUICK|lf-layout|tb-nav|nav-toggle/.test(app))
ok('App.vue 无侧栏目录树（F1 无侧栏直达）',
  !app.includes('<aside class="sidebar"') && !app.includes('sb-space-btn') && !app.includes('PINNED_ROUTES'))

// 2) 分类唯一性：13 个平行分类由 Registry 派生，不设一级空间
ok('tool-registry 不再保留一级空间（SPACES / spaceOfRoute）',
  !/\bSPACES\b/.test(registry) && !/spaceOf(?:Route|Workspace)/.test(registry))
ok('一级空间总览页与旧 /spaces 路由已彻底移除（不再兼容，直接走 404）',
  !fs.existsSync(join(root, 'src/views/SpaceView.vue')) &&
  !/SpaceView/.test(read('src/router/index.js')) && !/spaces\/:id/.test(read('src/router/index.js')))
ok('旧地址兼容层已移除（无 legacy-routes.js / 无全站重定向 / 无 #/ 改写）',
  !fs.existsSync(join(root, 'src/lib/legacy-routes.js')) &&
  !/legacy-routes|legacyQueryTarget|LEGACY_PATH_REDIRECTS|normalizeRoute/.test(read('src/router/index.js')) &&
  !/location\.hash/.test(read('src/router/index.js')))
ok('nav.js 底栏为 3 格（首页 / 搜索 / 我的，任务中心固定在顶栏右上）',
  /TAB_ITEMS = \[/.test(nav) && /id: 'home'/.test(nav) && /id: 'search'/.test(nav) &&
  /id: 'me'/.test(nav) && !/id: 'taskcenter'/.test(nav) && !/\.\.\.SPACES\.map/.test(nav))
ok('main.css 断点为 600 / 900 / 1200',
  /max-width: 599px/.test(css) && /max-width: 899px/.test(css) && /min-width: 1200px/.test(css))

// 3) 平台底线
for (const side of ['top', 'right', 'bottom', 'left']) {
  ok(`main.css 覆盖 safe-area-inset-${side}`, css.includes(`safe-area-inset-${side}`))
}
ok('移动端表单 16px 防 iOS 缩放', /font-size: 16px !important/.test(css))
ok('移动端热区 ≥44px', /min-height: 44px/.test(css) && /min-height: 48px/.test(css))
ok('五语外壳词条齐全',
  ['zh-CN', 'en', 'ja-JP', 'ko-KR', 'es-ES'].every((l) => new RegExp(`['"]?${l}['"]?\\s*:`).test(shell)) &&
  ['dropSmartTitle', 'workshopMark', 'workshopSlogan', 'recentTools', 'pinned', 'pinnedTag',
    'allCats', 'browseAll', 'feedback', 'preferences', 'services', 'tabNav', 'taskCenter'].every((k) => shell.includes(`${k}:`)))

// 4) F1 外壳契约：右上固定顺序 / 移动右上任务中心 / 面包屑仅工具名 / 我的页偏好设置
const rightOrder = ['data-testid="locale-toggle"', 'data-testid="theme-toggle"', '<TaskCenter', isPro ? 'data-testid="pro-entry"' : '<!-- PRO 入口 -->']
let lastIdx = -1
for (const token of rightOrder) {
  const i = app.indexOf(token)
  ok(`桌面右上固定顺序包含 ${token}`, i > lastIdx)
  if (i > lastIdx) lastIdx = i
}
ok('桌面顶栏中部唯一搜索入口（⌘K）',
  app.includes('class="shell-search"') && app.includes('openPalette') && /@media \(max-width: 599px\) \{[\s\S]*?\.shell-search \{ display: none; \}/.test(app))
ok('移动端右上为任务中心（语言/主题隐藏，任务中心常显且 44px 热区）',
  /\.ctx-right > \.lang-wrap, \.ctx-right > \[data-testid="theme-toggle"\] \{ display: none; \}/.test(app) &&
  !/\.tc-wrap \{ display: none; \}/.test(read('src/components/TaskCenter.vue')) &&
  /@media \(max-width: 599px\) \{ \.tc-badge \{ width: 44px; height: 44px; \} \}/.test(read('src/components/TaskCenter.vue')))
ok('移动底栏 3 格（首页 / 搜索 / 我的，任务中心不再占格）',
  app.includes('data-testid="tabbar-search"') && !app.includes('tabbar-taskcenter') &&
  app.includes('v-model:open="taskCenterOpen"'))
ok('面包屑只保留工具名，不再拼接一级空间（工坊 / 创作 / 书斋）',
  app.includes('class="crumb-title"') && !app.includes('crumb-sep') && !/spaceTitle|spaceOfRoute/.test(app))
ok('「我的」页含偏好设置（主题切换 + 五语芯片）',
  me.includes('data-testid="me-theme-toggle"') && me.includes('class="lang-chip"') && me.includes("shellText('preferences')"))
ok('页脚提供离线内核与意见反馈入口', app.includes('/me#offline') && app.includes("shellText('feedback')"))

// 5) 首页 F1 契约：本地工坊标识 / 最近使用 / 常用工具 / 分类铺平
ok('首页强化「本地工坊」标识', home.includes('class="workshop-mark"') && home.includes("shellText('workshopMark')") && home.includes("shellText('workshopSlogan')"))
ok('首页最近使用置顶（原空间卡位置）',
  home.indexOf('class="recent-hero"') < home.indexOf('class="pinned-section"') &&
  home.indexOf('class="recent-hero"') < home.indexOf('id="anchors"') &&
  home.includes('recentTools'))
ok('首页常用工具独立区块（7 项 + Pro 配方流水线插点）',
  home.includes('class="pin-grid"') && home.includes('PINNED_TO') &&
  (isPro ? home.includes('data-testid="pro-pinned-pipeline"') : home.includes('<!-- PRO 常用工具插点 -->')))
ok('首页分类全部铺平（13 组 63 道工序 + 锚点横滑）',
  home.includes('id="anchors"') && home.includes('id="cats"') && !home.includes('<details id="all-tools"'))
ok('首页移除三大空间卡与任务列表',
  !home.includes('class="space-cards"') && !home.includes('<TaskBoard') && !home.includes('TaskBoard'))

// 6) 双版 PRO 分策
if (isPro) {
  ok('Pro 右上角保留简化 PRO 徽章（已激活绿点），移动端隐藏并收入「我的」',
    app.includes('data-testid="pro-entry"') && app.includes('quiet-pro') && app.includes('proActive') &&
    app.includes('.tb-pro.quiet-pro { display: none; }') &&
    me.includes('data-testid="me-pro-entry"'))
  ok('Pro 常用工具在激活态展示配方流水线', home.includes('data-testid="pro-pinned-pipeline"'))
  ok('Pro 入口无发光渐变', !/tb-pro\s*\{[^}]*var\(--grad\)/.test(app))
} else {
  ok('FOSS 无常驻 PRO 入口', !/data-testid="pro-entry"/.test(app))
  ok('FOSS 首页无 PRO 横幅', !/pro-banner/.test(home))
  ok('FOSS 关于页保留克制的 Pro 文本链接', fs.existsSync(join(root, 'src/views/About.vue')) &&
    read('src/views/About.vue').includes('data-testid="pro-entry-about"'))
}

// 7) 交互细节回归护栏
const offlineCores = fs.existsSync(join(root, 'src/components/OfflineCores.vue')) ? read('src/components/OfflineCores.vue') : ''
ok('离线内核锚点存在且不再指向死链 /#offline',
  !/to="\/#offline"/.test(app) && offlineCores.includes('id="offline"') && app.includes('/me#offline'))
ok('全局极光/网格伪元素已移除', !/body::before/.test(css) && !/body::after/.test(css))
ok('面板与卡片不再使用玻璃拟态/图标辉光', !/backdrop-filter/.test(css) && !/drop-shadow/.test(css))
ok('骨架布局断点不再被 pointer: coarse 污染',
  !/@media \(max-width: 599px\), \(pointer: coarse\) \{[^}]*a-grid/.test(css))
ok('智能拖放推荐目标全部消费暂存文件',
  fs.existsSync(join(root, 'tests/unit/route-hint.test.mjs')) &&
  read('tests/unit/route-hint.test.mjs').includes('consumeStagedFiles'))

// 8) 一级路由与单一品牌
ok('tool-registry 声明一级路由并排除在空间与分类之外',
  registry.includes('PRIMARY_ROUTES') && /isPrimaryRoute\(t\.route\)/.test(registry) &&
  /isPrimaryRoute\(route\)\) return ''/.test(registry))
ok('命令面板不再注入一级空间名（按标题/短名/分类检索）',
  !read('src/components/CommandPalette.vue').includes('spaceTitle') &&
  read('src/components/CommandPalette.vue').includes('groupLabel(r.group)'))

// 9) flush 白名单
const routerSrc = read('src/router/index.js')
const flushLit = (routerSrc.match(/flush: new Set\(\[([^\]]*)\]\)/) || [])[1] || ''
const flushPaths = [...flushLit.matchAll(/'([^']+)'/g)].map((m) => m[1])
const skB = (routerSrc.match(/const SKELETON_B = new Set\(\[([\s\S]*?)\]\)/) || [])[1] || ''
ok('flush 白名单仅 /text',
  flushPaths.length === 1 && flushPaths[0] === '/text' && !flushLit.includes('/wechat-article') && !flushLit.includes('/recipe-pro'),
  flushPaths.join(','))
ok('flush 路由必须都在 B 骨架集合内',
  flushPaths.length > 0 && flushPaths.every((p) => skB.includes("'" + p + "'")))
ok('公众号排版页保留 B 骨架但不进 flush',
  skB.includes("'/wechat-article'") && !flushPaths.includes('/wechat-article'))

if (problems.length) {
  console.error('=== 导航体系护栏：失败 ===')
  for (const p of problems) console.error('✗ ' + p)
  process.exit(1)
}
console.log(`=== 导航体系护栏：通过 === F1 无侧栏 · 无一级空间 · 右上固定顺序 · 3 格底栏 · 首页最近/常用/铺平 · 16px/44px · ${isPro ? 'Pro 移动端收入我的' : 'FOSS 无常驻 Pro 入口'}`)
