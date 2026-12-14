import fs from 'node:fs'
import path from 'node:path'

export function updateTaskSwitcher(source) {
  const switcher = `    <WorkTaskSwitcher :tasks="workTasks" :current-id="workCurrentId" :busy-task="busyTask"
      :drop-ask="dropAsk" :delete-failures="deleteFailures" :task-meta="taskMeta" :task-live="taskLive"
      @select="openWorkTask" @delete="askDropTask" @cancel-delete="dropAsk = ''" />`
  if (source.includes('<WorkTaskSwitcher')) {
    return source
      .replace(/    <WorkTaskSwitcher[\s\S]*?<\/WorkTaskSwitcher>/, switcher)
      .replace(/^  shortTitle,\r?\n/m, '')
      .replace(' @pause="togglePauseTask"', '')
  }
  const sidebar = /    <!-- 任务列表：[^\n]*-->\r?\n    <aside class="wside"[\s\S]*?    <\/aside>\r?\n/
  const title = '    <div class="wt" id="w-title">—</div>'
  if (!sidebar.test(source) || !source.includes(title)) throw new Error('工作台任务栏结构已变化，停止生成')
  return source.replace(sidebar, '').replace(title, switcher)
    .replace("import { useRoute, useRouter } from 'vue-router'", "import { useRoute, useRouter } from 'vue-router'\nimport WorkTaskSwitcher from '@/components/workbench/WorkTaskSwitcher.vue'")
    .replace(/^  shortTitle,\r?\n/m, '')
    .replace(/\/\*\* 左栏被钉住[^\n]*\*\/\r?\nconst workSidePinned = ref\(false\)\r?\n/, '')
}

export function generateTaskSwitcher(root) {
  const file = path.join(root, 'src/views/PrototypeShell.vue')
  const source = fs.readFileSync(file, 'utf8')
  const updated = updateTaskSwitcher(source)
  if (updated !== source) fs.writeFileSync(file, updated.replace(/\r?\n/g, source.includes('\r\n') ? '\r\n' : '\n'))
}
