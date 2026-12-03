import fs from 'node:fs'
import path from 'node:path'
import { updateDetailNavigation } from './detail-navigation.mjs'

export function updateHomeMotion(source) {
  source = source.replace(/\r\n/g, '\n')
  const statement = "import { transitionSiteContent } from '@/utils/siteMotion'"
  source = source.replace(statement + '\n', '')
  source = source.replace('// @ts-nocheck\n', '// @ts-nocheck\n' + statement + '\n')
  source = source.replace("year:c.year||base.year||'',", "year:String(c.year||base.year||''),")
  for (const [name, argument, value] of [['Cat', 'c', 'mainContestName(c)'], ['Year', 'y', 'y'], ['Type', 't', 't']]) {
    const before = `export function set${name}(${argument}){ state.${name.toLowerCase()}=${value}; renderFilters(); renderGrid(); }`
    const after = `export function set${name}(${argument}){ return transitionSiteContent($('grid').closest('.section'), function(){ state.${name.toLowerCase()}=${value}; renderFilters(); renderGrid(); }); }`
    const afterPaged = `export function set${name}(${argument}){ return transitionSiteContent($('grid').closest('.section'), function(){ state.${name.toLowerCase()}=${value}; casePage=1; renderFilters(); renderGrid(); }); }`
    if (source.includes(after) || source.includes(afterPaged)) continue
    if (!source.includes(before)) throw new Error(`找不到首页 ${name} 筛选动效生成锚点`)
    source = source.replace(before, after)
  }
  return source
}

export function updateDetailTabMotion(source) {
  source = source.replace(/\r\n/g, '\n')
  const statement = "import { transitionSiteContent } from '@/utils/siteMotion'"
  source = source.replace(statement + '\n', '').replace('// @ts-nocheck\n', '// @ts-nocheck\n' + statement + '\n')
  if (source.includes('function applyDetailTab(t)')) return source
  const before = 'export function setDetailTab(t){'
  if (!source.includes(before)) throw new Error('找不到详情标签页生成锚点')
  return source.replace(before, `export function setDetailTab(t){
  if(state.detailTab===t && $('panel-'+t).classList.contains('on')) return;
  return transitionSiteContent(document.querySelector('#view-detail.on .dbody'), function(){ applyDetailTab(t); });
}

function applyDetailTab(t){`).replace("window.scrollTo({top:0,behavior:'smooth'});", "window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});")
}

export function generateSiteMotion(root) {
  for (const [file, transform] of [
    ['src/legacy/prototype/core.ts', updateDetailNavigation],
    ['src/legacy/prototype/home.ts', updateHomeMotion],
    ['src/legacy/prototype/detail/index.ts', updateDetailTabMotion],
  ]) {
    const target = path.join(root, file)
    const source = fs.readFileSync(target, 'utf8')
    const updated = transform(source)
    if (source.replace(/\r\n/g, '\n') !== updated) fs.writeFileSync(target, /\r\n/.test(source) ? updated.replace(/\n/g, '\r\n') : updated)
  }
}
