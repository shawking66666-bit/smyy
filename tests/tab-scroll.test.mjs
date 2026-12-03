import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const tabScrollSource = fs.readFileSync(new URL('../src/utils/tabScroll.ts', import.meta.url), 'utf8')
const tabScrollTranspiled = ts.transpileModule(tabScrollSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

function loadTabScroll(win, getStyle = el => el) {
  return new Function('exports', 'window', 'getComputedStyle', tabScrollTranspiled + '; return exports')(
    {},
    win,
    getStyle,
  )
}

test('stickyNavScrollTop 计算前一个可见兄弟节点、隐藏兄弟跳过、margin 折叠与父容器兜底', () => {
  const win = { scrollY: 100, scrollTo() {} }
  const { stickyNavScrollTop } = loadTabScroll(win)

  // 1. 存在前一个可见兄弟节点，并按 CSS margin 折叠取 Math.max(prevMarginBottom, navMarginTop)
  const visiblePrev = {
    hidden: false,
    display: 'block',
    marginBottom: '12px',
    getBoundingClientRect: () => ({ bottom: 250 - win.scrollY }),
  }
  const hiddenPrevA = { hidden: true, display: 'block', getBoundingClientRect: () => ({ bottom: 999 }) }
  const hiddenPrevB = { hidden: false, display: 'none', getBoundingClientRect: () => ({ bottom: 999 }) }
  hiddenPrevB.previousElementSibling = visiblePrev
  hiddenPrevA.previousElementSibling = hiddenPrevB

  const navEl = {
    top: '66px',
    marginTop: '22px',
    previousElementSibling: hiddenPrevA,
  }
  // prevBottom = 250, gap = max(12, 22) = 22, stickyTop = 66 => 250 + 22 - 66 = 206
  assert.equal(stickyNavScrollTop(navEl), 206)

  // 2. 没有前一个可见兄弟节点时回退到父元素 top + paddingTop + navMarginTop - stickyTop
  const parentEl = {
    paddingTop: '96px',
    getBoundingClientRect: () => ({ top: 0 - win.scrollY }),
  }
  const orphanNav = {
    top: '66px',
    marginTop: '18px',
    previousElementSibling: null,
    parentElement: parentEl,
  }
  // 0 + 96 + 18 - 66 = 48
  assert.equal(stickyNavScrollTop(orphanNav), 48)
  assert.equal(stickyNavScrollTop(null), null)
})

test('preserveStickyNavScroll 在吸顶前/临界位置不滚动，深滚后对齐到吸顶位置而非页顶', () => {
  const calls = []
  const win = {
    scrollY: 0,
    scrollTo: arg => {
      calls.push(arg)
      if (typeof arg?.top === 'number') win.scrollY = arg.top
    },
  }
  const { preserveStickyNavScroll } = loadTabScroll(win)
  const prev = {
    hidden: false,
    display: 'block',
    marginBottom: '0px',
    getBoundingClientRect: () => ({ bottom: 286 - win.scrollY }),
  }
  const nav = {
    top: '66px',
    marginTop: '0px',
    previousElementSibling: prev,
  }
  // stickyY = 286 - 66 = 220

  win.scrollY = 120
  assert.equal(preserveStickyNavScroll(nav), false)
  assert.deepEqual(calls, [])

  win.scrollY = 220
  assert.equal(preserveStickyNavScroll(nav), false)
  assert.deepEqual(calls, [])

  win.scrollY = 1400
  assert.equal(preserveStickyNavScroll(nav), true)
  assert.deepEqual(calls, [{ top: 220, behavior: 'instant' }])
  assert.equal(win.scrollY, 220)
})

test('站内所有页内导航页均接入吸顶与切换保位，大导航栏 SiteNav 保持不变', () => {
  const read = rel => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8')

  const memberCenter = read('src/views/MemberCenterView.vue')
  assert.match(memberCenter, /preserveStickyNavScroll\(tabsEl\.value\)/)
  assert.match(memberCenter, /\.tabs\s*\{[\s\S]*?position:\s*sticky;[\s\S]*?top:\s*66px;/)

  const memberAdmin = read('src/views/MemberAdminView.vue')
  assert.match(memberAdmin, /preserveStickyNavScroll\(tabsEl\.value\)/)
  assert.match(memberAdmin, /\.tabs\s*\{[\s\S]*?position:\s*sticky;[\s\S]*?top:\s*66px;/)

  const mineLibrary = read('src/components/MineLibrary.vue')
  assert.match(mineLibrary, /preserveStickyNavScroll\(toolbarEl\.value\)/)
  assert.match(mineLibrary, /\.ach-toolbar\s*\{[^}]*position:\s*sticky;\s*top:\s*66px;/)
  assert.doesNotMatch(mineLibrary, /to\s*\{\s*opacity:\s*1;\s*transform:\s*translateY\(0\);\s*\}/)

  const detailIndex = read('src/legacy/prototype/detail/index.ts')
  assert.match(detailIndex, /preserveStickyNavScroll\(/)

  const siteNav = read('src/components/site/SiteNav.vue')
  assert.doesNotMatch(siteNav, /preserveStickyNavScroll/)
})
