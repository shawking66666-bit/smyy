import fs from 'node:fs'
import path from 'node:path'

export function updateWorkbenchStatus(source) {
  return source.replace(/^[ \t]*<div class="steps" id="w-steps"><\/div>\r?\n/m, '')
}

export function generateWorkbenchStatus(root) {
  const target = path.join(root, 'src/views/PrototypeShell.vue')
  const source = fs.readFileSync(target, 'utf8')
  const updated = updateWorkbenchStatus(source)
  if (updated !== source) fs.writeFileSync(target, updated)
}
