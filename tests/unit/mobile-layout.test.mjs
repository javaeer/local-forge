import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CATEGORIES, TOOLS_REGISTRY, categoryOfRoute, PRIMARY_ROUTES, isPrimaryRoute,
} from '../../src/lib/tool-registry.js'
import { TAB_ITEMS, activeTabOf, shellText } from '../../src/lib/nav.js'
import { tFor } from '../../src/lib/i18n.dev.js'
import { LOCALE_ORDER } from '../../src/lib/i18n.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

test('统一分类：13 个平行分类覆盖全部工具路由且不设一级空间', () => {
  const ids = CATEGORIES.map((c) => c.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(CATEGORIES.length, 13)
  for (const c of CATEGORIES) {
    assert.ok(!('space' in c), `分类 ${c.id} 仍残留一级空间字段`)
    assert.ok(c.routes.length > 0, `空分类 ${c.id}`)
  }
  const covered = new Set()
  for (const t of TOOLS_REGISTRY) {
    if (!isPrimaryRoute(t.route)) assert.equal(categoryOfRoute(t.route), t.workspace)
    covered.add(t.route)
  }
  for (const c of CATEGORIES) for (const r of c.routes) assert.ok(covered.has(r))
})

test('底栏与外壳文案五语齐全', () => {
  for (const loc of LOCALE_ORDER) {
    for (const k of ['home', 'me', 'more', 'settings', 'theme', 'language', 'search', 'noResults',
      'dropSmartTitle', 'workshopMark', 'workshopSlogan', 'recentTools', 'pinned', 'pinnedTag',
      'allCats', 'browseAll', 'feedback', 'preferences', 'services', 'tabNav', 'tabSearch', 'taskCenter']) {
      const got = tFor('shell.' + k, loc)
      assert.notEqual(got, 'shell.' + k, `${loc} 缺 shell.${k}`)
    }
  }
  assert.equal(TAB_ITEMS.length, 3)
  assert.deepEqual(TAB_ITEMS.map((x) => x.id), ['home', 'search', 'me'])
})

test('全部路由拥有唯一底栏归属（工具页隐藏底栏，首页/信息页高亮对应格）', () => {
  const tabIds = new Set(['home', 'tool', 'me'])
  for (const t of TOOLS_REGISTRY) {
    const tab = activeTabOf(t.route)
    assert.ok(tabIds.has(tab), `${t.route} 归属未知底栏 ${tab}`)
    if (t.workspace !== 'about' && t.route !== '/') assert.equal(tab, 'tool', `${t.route} 应隐藏底栏`)
  }
  assert.equal(activeTabOf('/'), 'home')
  assert.equal(activeTabOf('/qr-code'), 'tool')
  assert.equal(activeTabOf('/classics'), 'tool')
  assert.equal(activeTabOf('/recipe-pro'), 'tool')
  assert.equal(activeTabOf('/me'), 'me')
  assert.equal(activeTabOf('/about'), 'me')
  assert.equal(activeTabOf('/nonexistent'), 'me')
  assert.equal(activeTabOf('/zip-compress'), 'tool')
})

test('旧布局零残留：无 lf-layout、无双布局开关、无 5 入口同开面板', () => {
  const app = read('src/App.vue')
  const theme = read('src/lib/theme.js')
  assert.ok(!/lf-layout|setLayout|currentLayout/.test(theme))
  assert.ok(!/layout-toggle|layout-topbar|TOP_QUICK|tb-nav|top-search/.test(app))
  assert.ok(!/onNavToggle/.test(app))
})

test('移动平台底线：表单 16px、热区 ≥44px、四向 safe-area、三层断点', () => {
  const css = read('src/styles/main.css')
  assert.match(css, /font-size: 16px !important/)
  assert.match(css, /min-height: 44px/)
  assert.match(css, /min-height: 48px/)
  for (const side of ['top', 'right', 'bottom', 'left']) {
    assert.ok(css.includes(`safe-area-inset-${side}`), `缺 safe-area-inset-${side}`)
  }
  assert.match(css, /max-width: 599px/)
  assert.match(css, /max-width: 899px/)
  assert.match(css, /min-width: 1200px/)
  assert.match(css, /font-variant-numeric: tabular-nums/)
  // 视觉噪音已清除：不再有全局伪元素极光/网格、玻璃拟态、图标辉光
  assert.ok(!css.includes('body::before') && !css.includes('body::after'), '全局极光/网格伪元素必须移除')
  assert.ok(!css.includes('backdrop-filter'), '面板/卡片不得再使用玻璃拟态')
  assert.ok(!css.includes('drop-shadow'), '图标不得再使用辉光')
  // 布局断点只按视口宽度；粗指针只用于触控热区，不允许把平板/触屏本切进手机单栏
  const coarseBlocks = [...css.matchAll(/@media \(max-width: 599px\), \(pointer: coarse\) \{([\s\S]*?)\n\}/g)].map((m) => m[1])
  assert.ok(coarseBlocks.every((b) => !/a-grid|\.a-params|content\.sk-B|content\.sk-C/.test(b)),
    '布局断点被 pointer: coarse 污染（触屏平板会被切成手机单栏）')
})

test('主按钮对比度与触屏面板形态', () => {
  const css = read('src/styles/main.css')
  assert.match(css, /--btn-bg: #e8833a/)
  assert.match(css, /--btn-fg: #1a1109/)
  assert.match(css, /--btn-bg: #b84e14/)
  assert.match(css, /--btn-fg: #ffffff/)
  const palette = read('src/components/CommandPalette.vue')
  assert.match(palette, /isTouch/)
  assert.match(palette, /\.palette \.p-path, \.palette \.p-new, \.palette \.p-foot \{ display: none; \}/)
  const tip = read('src/components/HelpTip.vue')
  assert.match(tip, /lf-warn-tip-shown/)
  assert.ok(!/^\s*<HelpTip[^>]*\sopen[\s>]/m.test(read('src/views/parts/ZipCompress.vue')))
})

test('骨架 C 阅读工具条：三页接入翻页、无重复搜索框、卸载复位不留残留', () => {
  for (const f of ['Bencao', 'Classics', 'TcmBooks']) {
    const src = read('src/views/' + f + '.vue')
    assert.match(src, /:can-prev="canPrev"/, `${f} 未接线 canPrev`)
    assert.match(src, /:can-next="canNext"/, `${f} 未接线 canNext`)
    assert.match(src, /@prev="(prevItem|shift\(-1\))"/, `${f} 未接线 prev`)
    assert.match(src, /@next="(nextItem|shift\(1\))"/, `${f} 未接线 next`)
    assert.ok(!src.includes('@search='), `${f} 仍绑定已被移除的重复搜索框`)
  }
  const bar = read('src/components/ReaderBar.vue')
  assert.ok(!bar.includes('c-search'), 'ReaderBar 不应再内嵌重复搜索框')
  assert.ok(bar.includes('onUnmounted(reset)'), 'ReaderBar 缺少卸载复位（c-toc-open 会残留）')
  assert.match(bar, /removeProperty\('--reader-size'\)/)
  const pane = read('src/lib/pane.js')
  assert.ok(pane.includes('onUnmounted(reset)'), 'pane 缺少卸载复位（data-pane 会残留）')
  assert.ok(pane.includes('hasPane'), 'pane 未按真实分栏暴露 Tab')
})

test('骨架 B 三个工作台页只声明真实存在的分栏（无空白「属性」Tab）', () => {
  for (const f of ['QrCode', 'WechatArticle', 'TextTool']) {
    const src = read('src/views/' + f + '.vue')
    assert.ok(src.includes("usePane('edit', ['edit', 'preview'])"), `${f} 分栏清单未收敛`)
    assert.match(src, /v-if="hasPane\('props'\)"/, `${f} 未按存在性渲染属性 Tab`)
  }
})

test('骨架 C 路由标记：阅读类页在 C 集合、工作台类页在 B 集合', () => {
  const router = read('src/router/index.js')
  const b = (router.match(/const SKELETON_B = new Set\(\[([\s\S]*?)\]\)/) || [])[1] || ''
  const c = (router.match(/const SKELETON_C = new Set\(\[([\s\S]*?)\]\)/) || [])[1] || ''
  for (const p of ["'/wechat-article'", "'/text'", "'/qr-code'"]) assert.ok(b.includes(p), `SKELETON_B 缺 ${p}`)
  for (const p of ["'/bencao'", "'/classics'", "'/tcmbooks'"]) assert.ok(c.includes(p), `SKELETON_C 缺 ${p}`)
})

test('首页是一级导航：不属任何分类，一级空间（工坊 / 创作 / 书斋）已取消', () => {
  assert.deepEqual(PRIMARY_ROUTES, ['/'])
  assert.equal(categoryOfRoute('/'), '')
  for (const c of CATEGORIES) assert.ok(!c.routes.includes('/'), `分类 ${c.id} 混入首页`)
  const app = read('src/App.vue')
  const home = read('src/views/Home.vue')
  assert.ok(app.includes('class="ctx-brand"'), '顶栏缺少唯一品牌')
  assert.ok(!app.includes('<aside class="sidebar"'), 'F1 不应渲染侧栏')
  assert.ok(home.includes('class="recent-hero"') && home.includes('class="pin-grid"'), '首页缺少最近使用与常用工具')
  // 一级空间不再出现在任何界面出口
  assert.ok(!/spaceTitle|spaceOfRoute|crumb-sep/.test(app), '顶栏仍拼接一级空间面包屑')
  assert.ok(!read('src/lib/nav.js').includes('spaceTitle'), 'nav.js 仍导出空间标题')
  assert.ok(!read('src/components/CommandPalette.vue').includes('spaceTitle'), '命令面板仍注入空间名')
  assert.ok(!/SpaceView/.test(read('src/router/index.js')), '路由仍挂载空间总览页')
})

test('单一品牌标识与排版（顶栏唯一 LocalForge 字标，移动端收为 LF 徽标）', () => {
  const app = read('src/App.vue')
  assert.ok(app.includes('class="ctx-mark"') && app.includes('class="ctx-word"'), '顶栏品牌结构缺失')
  assert.ok(!app.includes('<aside class="sidebar"'), '无侧栏后不得出现第二品牌')
  assert.match(app, /@media \(max-width: 599px\) \{[\s\S]*?\.ctx-word \{ display: none; \}/, '移动端未隐藏品牌字标')
  assert.match(app, /@media \(max-width: 599px\) \{[\s\S]*?\.shell-search \{ display: none; \}/, '移动端未隐藏顶栏搜索')
})

test('配方页 recipe-pro 可整页滚动（Pro 门控：不在 flush 白名单 / 根容器不裁切溢出）', () => {
  try { read('src/views/RecipePro.vue') } catch { return } // FOSS 无此页
  const router = read('src/router/index.js')
  const flushLit = (router.match(/flush: new Set\(\[([^\]]*)\]\)/) || [])[1] || ''
  assert.ok(flushLit.length > 0, '未找到 flush 白名单字面量')
  assert.ok(!flushLit.includes('/recipe-pro'), 'recipe-pro 不得进 flush 白名单（100dvh + overflow:hidden 会把长页裁死）')
  const root = (read('src/views/RecipePro.vue').match(/\.recipe-pro \{[^}]*\}/) || [''])[0]
  assert.ok(root.length > 0, '缺少 .recipe-pro 根样式')
  assert.ok(!/overflow\s*:\s*(hidden|clip)/.test(root), '.recipe-pro 根容器不得裁切溢出')
  assert.match(root, /max-width:\s*1060px/)
})

test('阅读器 v2 护栏：四页共用 ReaderShell、无内嵌滚动、无局部 toast、主题有对比度基线', () => {
  const css = read('src/styles/main.css')
  // 双滚动容器是「界面在飘」的根因：正文不得再有内嵌滚动框，也不得再用整页替换隐藏正文
  assert.ok(!/max-height\s*:\s*62vh/.test(css), 'main.css 仍存在 62vh 内嵌滚动')
  assert.ok(!/c-toc-open/.test(css), 'main.css 仍存在 c-toc-open 隐藏正文的旧机制')
  assert.ok(!/c-toc-open/.test(read('src/App.vue')), 'App.vue 仍在清理 c-toc-open')
  for (const f of ['Classics', 'TcmBooks', 'TcmChants', 'Bencao']) {
    const src = read(`src/views/${f}.vue`)
    assert.match(src, /components\/reader\/ReaderShell\.vue/, `${f} 未接入 ReaderShell`)
    assert.match(src, /components\/reader\/ReaderText\.vue/, `${f} 未使用 ReaderText 渲染正文（划线/搜索高亮）`)
    assert.ok(!/class="toast"/.test(src), `${f} 仍有局部 toast（应走全局 pushToast）`)
    assert.ok(!/ReaderBar/.test(src), `${f} 仍引用旧 ReaderBar`)
  }
  // 工具条吸顶（组内样式）
  const toolbar = read('src/components/reader/ReaderToolbar.vue')
  assert.match(toolbar, /\.reader-toolbar\s*\{[\s\S]*?position:\s*sticky[\s\S]*?top:\s*var\(--ctxbar-h/, '工具条未吸顶到 --ctxbar-h')
  assert.match(toolbar, /data-testid="reader-bar"/, '工具条缺少兼容 testid')
  // 5 套主题令牌（auto 用全局）+ 对比度脚本覆盖
  for (const th of ['paper', 'sepia', 'green', 'night']) {
    assert.ok(css.includes(`[data-reader-theme="${th}"] .reader-stage`), `缺少主题 ${th}`)
  }
  assert.match(read('scripts/check-contrast.mjs'), /READER_THEMES/, '对比度脚本未覆盖阅读主题')
  // 正文渲染组件只用 v-safe-html，不得裸 v-html（XSS 护栏）
  const text = read('src/components/reader/ReaderText.vue')
  assert.match(text, /v-safe-html/)
  assert.ok(!/v-html/.test(text), 'ReaderText 出现裸 v-html')
})

test('收尾护栏：旧工作区壳已移除 + 受控 DropZone + 歌诀清空确认', () => {
  assert.ok(!existsSync(join(ROOT, 'src/components/WorkspaceShell.vue')), '旧工作区壳 WorkspaceShell 已随独立路由迁移移除')
  for (const f of ['ArchiveWorkspace', 'PdfWorkspace', 'MediaWorkspace', 'UnlockWorkspace', 'OfficeWorkspace', 'MeterWorkspace', 'GrammarWorkspace']) {
    assert.ok(!existsSync(join(ROOT, `src/views/${f}.vue`)), `旧工作区壳 ${f}.vue 应已移除`)
  }
  assert.ok(!/spaces\/:id/.test(read('src/router/index.js')), '旧空间总览路由应已彻底移除（不再兼容）')
  assert.ok(!existsSync(join(ROOT, 'src/lib/legacy-routes.js')), '旧地址兼容模块 legacy-routes.js 应已删除')
  // 所有含 DropZone 的视图都应以受控 picked / clear 接入，避免内部 autoPicked 与父状态脱节
  // Pro 独有视图（RecipePro.vue）单独维护，不纳入共性护栏
  const files = execFileSync('grep', ['-rln', '<DropZone', 'src/views'], { encoding: 'utf8' })
    .trim().split('\n').filter((f) => !f.endsWith('RecipePro.vue'))
  assert.ok(files.length >= 20, `DropZone 页数异常：${files.length}`)
  for (const f of files) {
    const src = read(f)
    const tags = src.match(/<DropZone\b[\s\S]*?\/>/g) || []
    assert.ok(tags.length, `${f} 无 DropZone 标签`)
    for (const tag of tags) {
      assert.match(tag, /:picked=/, `${f} 有 DropZone 未受控绑定 :picked`)
      assert.match(tag, /@clear=/, `${f} 有 DropZone 未处理 @clear`)
    }
  }
  const chants = read('src/views/TcmChants.vue')
  assert.match(chants, /askConfirm\(\{[\s\S]*clearRecited/, '歌诀清空背诵进度未接二次确认')
})

test('F1 导航契约：无侧栏 + 右上固定顺序 + 3 格底栏 + 移动任务中心在右上 + 首页常用与最近', () => {
  const app = read('src/App.vue')
  const home = read('src/views/Home.vue')
  const lit = (home.match(/const PINNED_TO = \[([^\]]*)\]/) || [])[1] || ''
  const routes = [...lit.matchAll(/'([^']+)'/g)].map((m) => m[1])
  assert.equal(routes.length, 7, `常用工具数量异常：${routes.length}`)
  for (const r of routes) assert.ok(TOOLS_REGISTRY.some((t) => t.route === r.split('?')[0]), `常用工具 ${r} 不在 Registry`)
  assert.ok(routes.includes('/batch') && routes.includes('/wechat-article'), '常用工具应含批处理工作台与公众号排版')
  assert.ok(!app.includes('expandedSpaces') && !app.includes('sidebarCollapsed'), '仍残留侧栏展开态')
  assert.ok(app.includes('data-testid="tabbar-search"') && !app.includes('tabbar-taskcenter'), '移动底栏应为 3 格（首页 / 搜索 / 我的）')
  assert.ok(/@media \(max-width: 599px\) \{[\s\S]*?\.ctx-right > \.lang-wrap, \.ctx-right > \[data-testid="theme-toggle"\] \{ display: none; \}/.test(app), '移动顶栏未隐藏语言/主题')
  assert.match(read('src/components/TaskCenter.vue'), /\.tc-badge \{ width: 44px; height: 44px; \}/, '移动任务中心热区不足 44px')
  const order = ['data-testid="locale-toggle"', 'data-testid="theme-toggle"', '<TaskCenter']
  assert.ok(order.every((k, i) => i === 0 || app.indexOf(k) > app.indexOf(order[i - 1])), '桌面右上固定顺序不符')
  assert.ok(home.indexOf('class="recent-hero"') < home.indexOf('class="pinned-section"'), '最近使用应在常用工具之前')
  assert.ok(!home.includes('<TaskBoard') && !home.includes('class="space-cards"'), '首页仍残留任务列表或三大空间卡')
  const pal = read('src/components/CommandPalette.vue')
  assert.ok(!pal.includes('spaceTitle') && pal.includes('groupLabel(r.group)'), '命令面板仍注入空间名')
})
