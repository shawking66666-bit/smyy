import fs from 'node:fs'
import path from 'node:path'

function replace(source, before, after) {
  if (source.includes(after)) return source
  if (!source.includes(before)) throw new Error('任务生命周期锚点已变化：' + before.slice(0, 70))
  return source.replace(before, after)
}

export function updateTaskAnalysis(source) {
  source = replace(source, "import { workHost } from './session'", "import { workHost, workKey } from './session'")
  source = replace(source, 'export function analysisBoot(title,fromDetail,cb){', `const analysisBoots = new Map();

export function analysisBootStop(key){
  if(key){ analysisBoots.get(key)?.(); return; }
  Array.from(analysisBoots.values()).forEach(function(stop){ stop(); });
}

export function analysisBoot(title,fromDetail,cb){`)
  source = replace(source, '  var done=false, timer=null, seenRunning=false;', `  var key=workKey();
  analysisBootStop(key);
  var done=false, timer=null, seenRunning=false;
  function stop(){
    done=true;
    if(timer) clearInterval(timer);
    analysisBoots.delete(key);
  }
  analysisBoots.set(key,stop);`)
  source = replace(source, '    if(done) return; done=true;\n    if(timer) clearInterval(timer);', '    if(done) return;\n    stop();')
  source = replace(source, '  timer=setInterval(function(){\n    var st=H.status();', '  timer=setInterval(function(){\n    if(done) return;\n    var st=H.status();')
  return source
}

export function updateTaskSession(source) {
  source = replace(source, 'getAnalysisHooks, getAnimationHooks, getWorkHooks', 'getAnalysisHooks, getAnimationHooks, getCodegenHooks, getWorkHooks')
  source = replace(source, "import { analysisRef, artifactCardBoot } from './analysis'", "import { analysisBootStop, analysisRef, artifactCardBoot } from './analysis'")
  source = source.replace(/export function workSessionStop\(key\)\{[\s\S]*?\n\}\n\n/g, '')
    .replace(/(export function workSessionDrop\(key\)\{\n)(?:  workSessionStop\(key\);\n)+/, '$1')
  source = replace(source, 'export function workSessionDrop(key){', `export function workSessionStop(key){
  analysisBootStop(key);
  if(runtime.workHostId!==key) return;
  var H=getAnalysisHooks(); if(H&&H.resetRuns) H.resetRuns();
  var A=getAnimationHooks(); if(A&&A.reset) A.reset();
  var C=getCodegenHooks(); if(C&&C.reset) C.reset();
}

export function workSessionDrop(key){
  workSessionStop(key);`)
  source = replace(source, 'export function workSessionBegin(fromDetail){', `export function workSessionBegin(fromDetail){
  analysisBootStop();
  var previous=getAnalysisHooks(); if(previous&&previous.resetRuns) previous.resetRuns();`)
  source = replace(source, '  if(!t||!t.title) return false;', `  if(!t||!t.title) return false;
  analysisBootStop();
  var previous=getAnalysisHooks(); if(previous&&previous.resetRuns) previous.resetRuns();`)
  return source
}

export function updateTaskDeletion(source) {
  source = replace(source, "import WorkTaskSwitcher from '@/components/workbench/WorkTaskSwitcher.vue'", "import WorkTaskSwitcher from '@/components/workbench/WorkTaskSwitcher.vue'\nimport { forgetTaskDirectorySession } from '@/stores/taskDirectory'")
  source = replace(source, '<WorkChatComposer />', '<WorkChatComposer :deleting="busyTask === workCurrentId" />')
  source = replace(source, "const dropAsk = ref('')", "const dropAsk = ref('')\nconst deleteFailures = ref<Record<string, string>>({})")
  source = replace(source, "  busyTask.value = ''\n  dropAsk.value = ''", "  busyTask.value = ''\n  dropAsk.value = ''\n  deleteFailures.value = {}")
  source = replace(source, 'function openWorkTask(id?: string): void {  const t', "function openWorkTask(id?: string): void {\n  if (busyTask.value && (id || workCurrentId.value) === busyTask.value) return\n  const t")
  source = replace(source, 'function taskMeta(t: WorkTask): string {', `function taskMeta(t: WorkTask): string {
  if (busyTask.value === t.id) return '正在请求平台删除'
  if (deleteFailures.value[t.id]) return deleteFailures.value[t.id]`)
  source = replace(source, ':drop-ask="dropAsk" :task-meta="taskMeta"', ':drop-ask="dropAsk" :delete-failures="deleteFailures" :task-meta="taskMeta"')
  const start = source.indexOf('/**\n * 删掉一条任务：')
  const end = source.indexOf('/* ── 脏标驱动', start)
  if (start < 0 || end < 0) throw new Error('删除任务函数边界已变化')
  return source.slice(0, start) + `/**
 * 删掉一条任务：平台确认 clear 成功后才移除本地绑定，失败保留重试入口。
 */
async function dropWorkTask(id: string): Promise<void> {
  if (busyTask.value) return
  const t = workTasks.value.find((x) => x.id === id)
  const handle = captureTask(id)
  if (!t || !handle) return
  busyTask.value = id
  delete deleteFailures.value[id]
  core.workSessionStop(id)
  try {
    if (t.threadId) await clearSession(t.threadId, () => isTaskHandleCurrent(handle))
    if (!isTaskHandleCurrent(handle)) return
    const wasCurrent = workCurrentId.value === id
    if (t.threadId) {
      forgetSessions([t.threadId])
      forgetTaskDirectorySession(t.threadId)
    }
    if (t.caseId) forgetAnimCache(t.caseId)
    removeTask(id)
    core.workSessionDrop(id)
    dropAsk.value = ''
    if (!wasCurrent) return
    if (workTasks.value.length) openWorkTask()
    else if (core.state.view === 'work') core.go('home')
  } catch (error) {
    if (!isTaskHandleCurrent(handle)) return
    deleteFailures.value[id] = '删除未确认 可重试删除'
    toastTip('平台删除未确认，任务和会话绑定已保留：' + (error instanceof Error ? error.message : '请求失败'))
  } finally {
    if (isTaskHandleCurrent(handle) || busyTask.value === id) busyTask.value = ''
  }
}

` + source.slice(end)
}

export function generateTaskLifecycle(root) {
  const updates = [
    ['src/legacy/prototype/workbench/analysis.ts', updateTaskAnalysis],
    ['src/legacy/prototype/workbench/session.ts', updateTaskSession],
    ['src/legacy/prototype/core.ts', source => replace(source, 'workMountedId, workSessionDrop,', 'workMountedId, workSessionStop, workSessionDrop,')],
    ['src/views/PrototypeShell.vue', updateTaskDeletion],
  ]
  for (const [name, update] of updates) {
    const file = path.join(root, name)
    const raw = fs.readFileSync(file, 'utf8')
    const source = raw.replace(/\r\n/g, '\n')
    const next = update(source)
    if (source !== next) fs.writeFileSync(file, raw.includes('\r\n') ? next.replace(/\n/g, '\r\n') : next)
  }
}
