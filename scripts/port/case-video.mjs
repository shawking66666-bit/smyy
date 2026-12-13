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
  const player = path.join(root, 'src/legacy/prototype/detail/video.ts')
  fs.writeFileSync(player, updateCaseVideoPoster(fs.readFileSync(player, 'utf8')))
  const detail = path.join(root, 'src/legacy/prototype/detail/index.ts')
  fs.writeFileSync(detail, updateCaseVideoCleanup(fs.readFileSync(detail, 'utf8')))
}

export function updateCaseVideoPoster(source) {
  if (!source.includes('loadCaseVideoPoster')) {
    source = "import { loadCaseVideoPoster, cancelCaseVideoPoster } from '@/utils/caseVideoPoster'\n" + source
    source = source.replace('  start.onclick = () => {', "  loadCaseVideoPoster(video, start, '/case-files/' + file.path.split('/').map(encodeURIComponent).join('/'))\n  start.onclick = () => {")
    source = source.replace("  if (!panel || !video || !video.getAttribute('src')) return", "  if (!panel || !video) return\n  cancelCaseVideoPoster(video)\n  if (!video.getAttribute('src')) return")
  }
  source = source
    .replace('height="720" controls controlsList=', 'height="720" controlsList=')
    .replace('<button type="button" class="case-video-start">', '<button type="button" class="case-video-start" aria-label="播放讲解视频">')
    .replace("    '<b>播放讲解视频</b><span>' + esc(file.name) + '</span></button></div>' +", "    '</button></div>' +")
    .replace("import { esc } from '../shared/dom'\n", '')
  if (!source.includes('    video.controls = true')) {
    source = source.replace('    start.hidden = true', '    start.hidden = true\n    video.controls = true')
    source = source.replace('  video.pause()\n', '  video.pause()\n  video.controls = false\n')
  }
  return source
}

export function updateCaseVideoCleanup(source) {
  return source
    .replace('renderCaseVideo, wireCaseVideo }', 'renderCaseVideo, wireCaseVideo, releaseCaseVideo }')
    .replace("    videoPanel.querySelector?.('video')?.pause();", '    releaseCaseVideo(videoPanel);')
    .replace("  if(videoPanel) videoPanel.querySelector?.('video')?.pause();", '  if(videoPanel) releaseCaseVideo(videoPanel);')
}
