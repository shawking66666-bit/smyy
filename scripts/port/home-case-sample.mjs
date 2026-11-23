import fs from 'node:fs'
import path from 'node:path'

export function updateHomeCaseSample(source) {
  if (source.includes('<HomeCaseSample />')) return source
  const block = /      <div class="chips">\r?\n[\s\S]*?      <\/div>/
  if (!block.test(source)) throw new Error('找不到首页示例按钮区域')
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  return source.replace(block, ['      <div class="chips">', '        <HomeCaseSample />', '      </div>'].join(newline))
    .replace("import SiteNav from '@/components/site/SiteNav.vue'", "import SiteNav from '@/components/site/SiteNav.vue'" + newline + "import HomeCaseSample from '@/components/site/HomeCaseSample.vue'")
}

export function generateHomeCaseSample(root) {
  const file = path.join(root, 'src/views/PrototypeShell.vue')
  const source = fs.readFileSync(file, 'utf8')
  const updated = updateHomeCaseSample(source)
  if (source !== updated) fs.writeFileSync(file, updated)
}
