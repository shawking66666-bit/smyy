import fs from 'node:fs'
import path from 'node:path'

export function updateCaseVideoShell(source) {
  if (!source.includes('data-tab="video"')) source = source.replace(
    '      <button class="tab on" data-tab="guide">',
    `      <button class="tab" data-tab="video" hidden>
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 8 6 4-6 4z"/></svg>
        讲解视频
      </button>
      <button class="tab on" data-tab="guide">`,
  )
  if (!source.includes('id="panel-video"')) source = source.replace(
    '    <div class="panel on" id="panel-guide"></div>',
    '    <div class="panel" id="panel-video"></div>\n    <div class="panel on" id="panel-guide"></div>',
  )
  return source
}

export function updateCaseVideoCore(source) {
  return source.replace("  setDetailTab('guide');", '  setDetailTab(state.detailTab);')
}

export function generateCaseVideo(root) {
  const shell = path.join(root, 'src/views/PrototypeShell.vue')
  fs.writeFileSync(shell, updateCaseVideoShell(fs.readFileSync(shell, 'utf8')))
  const core = path.join(root, 'src/legacy/prototype/core.ts')
  fs.writeFileSync(core, updateCaseVideoCore(fs.readFileSync(core, 'utf8')))
}
