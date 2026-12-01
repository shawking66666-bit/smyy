import fs from 'node:fs'
import path from 'node:path'

/**
 * 详情页「原题」入口：标签放在「实训指导书」左边，面板在标签切换区之后。
 *
 * 这个函数只做幂等插入，生成器与单独回填都走它，避免手改 PrototypeShell.vue
 * 后被下一次生成覆盖。
 */
export function updateCaseOriginalShell(source) {
  if (!source.includes('data-tab="original"')) {
    source = source.replace(
      '      <button class="tab on" data-tab="guide">',
      `      <button class="tab" data-tab="original" hidden>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>
        原题
      </button>
      <button class="tab on" data-tab="guide">`,
    )
  }
  if (!source.includes('id="panel-original"')) {
    source = source.replace(
      '    <div class="panel on" id="panel-guide"></div>',
      '    <div class="panel" id="panel-original"></div>\n    <div class="panel on" id="panel-guide"></div>',
    )
  }
  return source
}

export function generateCaseOriginal(root) {
  const shell = path.join(root, 'src/views/PrototypeShell.vue')
  fs.writeFileSync(shell, updateCaseOriginalShell(fs.readFileSync(shell, 'utf8')))
}
