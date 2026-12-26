// v-safe-html：白名单净化（XSS 向量全拒绝、正常 i18n 富文本保留）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sanitizeHtml, safeHtmlDirective } from '../../src/lib/safehtml.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')

test('危险标签与事件属性全部剥离', () => {
  const cases = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<svg/onload=alert(1)>',
    '<iframe src="https://evil.test"></iframe>',
    '<object data="x"></object>',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    '<b onclick="alert(1)" onmouseover=alert(2)>hi</b>',
    '<div style="background:url(javascript:alert(1));margin:4px">x</div>',
    '<p style="expression(alert(1))">x</p>',
    '<template><b>x</b></template>',
    '<noscript><img src=x onerror=alert(1)></noscript>',
  ]
  for (const c of cases) {
    const out = sanitizeHtml(c)
    assert.ok(!/<script|onerror|onload|onclick|onmouseover|javascript:|expression\(|data:text\/html|<iframe|<object|<svg|url\(/i.test(out), `未净化：${c} → ${out}`)
  }
})

test('正常 i18n 富文本保持结构', () => {
  const src = '<ol class="howto"><li><b>发送方</b>点「生成邀请」<code>.md</code></li></ol><p style="margin:8px 0 0">说明</p>'
  const out = sanitizeHtml(src)
  assert.ok(out.includes('<ol class="howto">'))
  assert.ok(out.includes('<b>发送方</b>'))
  assert.ok(out.includes('<code>.md</code>'))
  assert.ok(out.includes('style="margin:8px 0 0"'))
  assert.equal(sanitizeHtml('<b>x</b>'), '<b>x</b>')
})

test('style 按声明过滤：坏声明丢弃、好声明保留', () => {
  const out = sanitizeHtml('<div style="margin:4px;background:url(javascript:alert(1));color:red">x</div>')
  assert.equal(out, '<div style="margin:4px;color:red">x</div>')
})

test('链接只放行安全 scheme，演示控件保留视觉所需属性', () => {
  assert.equal(sanitizeHtml('<a href="https://e.com" target="_blank" rel="noopener">ok</a>'), '<a href="https://e.com" target="_blank" rel="noopener">ok</a>')
  assert.equal(sanitizeHtml('<a href="mailto:a@b.c">m</a>'), '<a href="mailto:a@b.c">m</a>')
  assert.equal(sanitizeHtml('<a href="/batch">local</a>'), '<a href="/batch">local</a>')
  assert.equal(sanitizeHtml('<a href="javascript:x">bad</a>'), '<a>bad</a>')
  const inp = sanitizeHtml('<label><input type="checkbox" checked placeholder="p" onfocus="x()">选项</label>')
  assert.equal(inp, '<label><input type="checkbox" checked placeholder="p">选项</label>')
})

test('指令挂载时写入净化后的 innerHTML，纯文本不误解', () => {
  const el = { innerHTML: '' }
  safeHtmlDirective.mounted(el, { value: '<b onclick="x">a</b><img src=x onerror=1>' })
  assert.equal(el.innerHTML, '<b>a</b>')
  safeHtmlDirective.updated(el, { value: '<i>b</i>', oldValue: '<b onclick="x">a</b><img src=x onerror=1>' })
  assert.equal(el.innerHTML, '<i>b</i>')
  safeHtmlDirective.updated(el, { value: '<i>b</i>', oldValue: '<i>b</i>' })
  assert.equal(el.innerHTML, '<i>b</i>')
})

test('全仓 .vue 不再使用 v-html，且 main.js 已注册 safe-html 指令', () => {
  const main = readFileSync(join(ROOT, 'src/main.js'), 'utf8')
  assert.ok(main.includes("app.directive('safe-html', safeHtmlDirective)"))
  const bad = []
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) walk(full)
      else if (name.endsWith('.vue')) {
        const src = readFileSync(full, 'utf8')
        if (/v-html\s*=/.test(src)) bad.push(full)
      }
    }
  }
  walk(join(ROOT, 'src'))
  assert.deepEqual(bad, [])
})
