import fs from 'node:fs'
import path from 'node:path'

/**
 * 详情页「原题」入口：标签与面板均放在第一位（位于「讲解视频」「实训指导书」之前）。
 *
 * 这个函数只做幂等插入，生成器与单独回填都走它，避免手改 PrototypeShell.vue
 * 后被下一次生成覆盖。
 */
export function updateCaseOriginalShell(source) {
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const tabAnchor = '    <div class="tabs-in" id="d-tabs">'
  const originalTabBlock = [
    '      <button class="tab" data-tab="original" hidden>',
    '        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>',
    '        赛题',
    '      </button>',
  ].join(eol)

  source = source.replace(
    /[ \t]*<button class="tab" data-tab="original"[^>]*>[\s\S]*?<\/button>\r?\n/,
    '',
  )
  if (!source.includes(tabAnchor)) {
    throw new Error('详情页导航锚点缺失，无法插入原题标签')
  }
  source = source.replace(tabAnchor, tabAnchor + eol + originalTabBlock)

  const panelAnchor = '  <div class="dbody">'
  const originalPanelLine = '    <div class="panel" id="panel-original"></div>'
  source = source.replace(/[ \t]*<div class="panel" id="panel-original"><\/div>\r?\n/, '')
  if (!source.includes(panelAnchor)) {
    throw new Error('详情页面板锚点缺失，无法插入原题面板')
  }
  source = source.replace(panelAnchor, panelAnchor + eol + originalPanelLine)

  return source
}

export function generateCaseOriginal(root) {
  const shell = path.join(root, 'src/views/PrototypeShell.vue')
  fs.writeFileSync(shell, updateCaseOriginalShell(fs.readFileSync(shell, 'utf8')))
}
