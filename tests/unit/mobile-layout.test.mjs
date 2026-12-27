import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  SPACES, CATEGORIES, TOOLS_REGISTRY, spaceOfRoute, categoryOfRoute,
  categoriesOfSpace, toolsOfSpace,
} from '../../src/lib/tool-registry.js'
import { TAB_ITEMS, activeTabOf, spaceTitle, shellText } from '../../src/lib/nav.js'
import { tFor } from '../../src/lib/i18n.dev.js'
import { LOCALE_ORDER } from '../../src/lib/i18n.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

test('统一分类：三大空间覆盖全部工具路由且二级分类唯一', () => {
  assert.equal(SPACES.length, 3)
  assert.deepEqual(SPACES.map((s) => s.id), ['files', 'studio', 'library'])
  const ids = CATEGORIES.map((c) => c.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const c of CATEGORIES) {
    assert.ok(c.space === '' ? c.id === 'about' : SPACES.some((s) => s.id === c.space), `分类 ${c.id} 未归属空间`)
    assert.ok(c.routes.length > 0, `空分类 ${c.id}`)
  }
  const covered = new Set()
  for (const t of TOOLS_REGISTRY) {
    if (t.workspace !== 'about') {
      const sp = spaceOfRoute(t.route)
      assert.ok(SPACES.some((s) => s.id === sp), `工具 ${t.id} 无空间归属`)
    }
    assert.equal(categoryOfRoute(t.route), t.workspace)
    covered.add(t.route)
  }
  for (const c of CATEGORIES) for (const r of c.routes) assert.ok(covered.has(r))
  for (const sp of SPACES) {
    assert.ok(categoriesOfSpace(sp.id).length >= 1)
    assert.ok(toolsOfSpace(sp.id).length >= 5)
  }
})

test('空间词条与底栏文案五语齐全', () => {
  for (const loc of LOCALE_ORDER) {
    for (const sp of SPACES) {
      assert.notEqual(tFor(sp.titleKey, loc), sp.titleKey, `${loc} 缺 ${sp.titleKey}`)
      assert.notEqual(tFor('space.' + sp.id + 'Desc', loc), 'space.' + sp.id + 'Desc')
    }
    for (const k of ['home', 'me', 'more', 'settings', 'theme', 'language', 'search', 'noResults', 'dropSmartTitle']) {
      const got = tFor('shell.' + k, loc)
      assert.notEqual(got, 'shell.' + k, `${loc} 缺 shell.${k}`)
    }
  }
  assert.equal(TAB_ITEMS.length, 5)
  assert.deepEqual(TAB_ITEMS.map((x) => x.id), ['home', 'files', 'studio', 'library', 'me'])
})

test('全部路由拥有唯一底栏归属（工具页按所属空间高亮）', () => {
  const tabIds = new Set(['home', 'files', 'studio', 'library', 'me'])
  for (const t of TOOLS_REGISTRY) {
    const tab = activeTabOf(t.route)
    assert.ok(tabIds.has(tab), `${t.route} 归属未知底栏 ${tab}`)
    if (t.workspace !== 'about' && t.route !== '/') assert.equal(tab, spaceOfRoute(t.route), `${t.route} 高亮与空间不一致`)
  }
  assert.equal(activeTabOf('/'), 'home')
  assert.equal(activeTabOf('/spaces/studio'), 'studio')
  assert.equal(activeTabOf('/me'), 'me')
  assert.equal(activeTabOf('/about'), 'me')
  assert.equal(activeTabOf('/nonexistent'), 'me')
  assert.equal(activeTabOf('/archive?ws=compress&split=1'), 'files')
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
  assert.match(css, /data-skeleton="B"/)
  assert.match(css, /data-skeleton="C"/)
  assert.match(css, /font-variant-numeric: tabular-nums/)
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
