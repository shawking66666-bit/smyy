import { computed, shallowRef, watch } from 'vue'
import { currentTask, type WorkTask } from '@/stores/tasks'
import { taskScope } from '@/stores/taskScope'

export interface DemoBackup {
  v: 1
  savedAt: number
  task: WorkTask
  draft: string
}

const PREFIX = 'smyy.work.demo-backup.'
export const demoBackups = shallowRef<DemoBackup[]>([])
export const demoBackup = computed(() => demoBackups.value[0] ?? null)
export const demoBackupError = shallowRef('')
export const demoBackupInitialized = shallowRef(false)

export function loadDemoBackup(): void {
  demoBackups.value = []
  demoBackupError.value = ''
  demoBackupInitialized.value = false
  const scope = taskScope.value
  if (!scope) return
  try {
    const raw = localStorage.getItem(PREFIX + scope.key)
    if (!raw) return
    const stored = JSON.parse(raw)
    const backups: DemoBackup[] = stored.v === 2 && Array.isArray(stored.records) ? stored.records : [stored]
    for (const backup of backups) {
      const task = backup?.task
      if (backup.v !== 1 || !Number.isFinite(backup.savedAt) || typeof backup.draft !== 'string' || !task ||
        task.scope?.key !== scope.key || task.scope.platformId !== scope.platformId ||
        task.scope.agentId !== scope.agentId || task.scope.userId !== scope.userId ||
        !['id', 'title', 'protoId', 'stage', 'stream', 'rail', 'caseId', 'threadId'].every(key =>
          typeof task[key as keyof WorkTask] === 'string') || !task.id || !task.title ||
        !['createdAt', 'updatedAt', 'step'].every(key => Number.isFinite(task[key as keyof WorkTask])) ||
        typeof task.fromDetail !== 'boolean' || typeof task.paused !== 'boolean' ||
        !Array.isArray(task.paperNames) || !task.paperNames.every(name => typeof name === 'string')) {
        throw new Error('本地演示备份无法读取 原记录仍保留')
      }
    }
    demoBackups.value = backups
    demoBackupInitialized.value = true
  } catch (error) {
    demoBackupError.value = error instanceof Error ? error.message : '读取本地演示备份失败'
  }
}

export function saveDemoBackup(view: { taskId: string; stream: string; rail: string; step: number; draft: string }): void {
  const task = currentTask()
  if (!task || task.id !== view.taskId) throw new Error('请先打开要保存的工作台任务')
  const backup: DemoBackup = {
    v: 1, savedAt: Date.now(), draft: view.draft,
    task: { ...task, stream: view.stream, rail: view.rail, step: view.step },
  }
  const records = [backup, ...demoBackups.value.filter(item => item.task.id !== task.id)]
  const raw = JSON.stringify({ v: 2, records })
  // 先写成功再更新提示，配额不足时原检查点仍可使用。
  localStorage.setItem(PREFIX + task.scope.key, raw)
  demoBackups.value = JSON.parse(raw).records
  demoBackupError.value = ''
  demoBackupInitialized.value = true
}

export function removeDemoBackup(taskId: string): void {
  const scope = taskScope.value
  if (!scope) return
  const records = demoBackups.value.filter(item => item.task.id !== taskId)
  if (records.length === demoBackups.value.length) return
  // 空列表也保留：刷新后不能把用户主动删空的存档当作首次使用而自动保存。
  localStorage.setItem(PREFIX + scope.key, JSON.stringify({ v: 2, records }))
  demoBackups.value = records
  demoBackupError.value = ''
  demoBackupInitialized.value = true
}

watch(taskScope, loadDemoBackup, { immediate: true, flush: 'sync' })
