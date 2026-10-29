import router from '@/router'
import { currentTask } from '@/stores/tasks'
import { putRequest, saveStreamSnapshot } from '@/data/runHandoff'

/** 产物的路径已由接口给出，保留完整路径以区分各问的同名入口。 */
export function openArtifactSandbox(path: string, label: string, caseId: string) {
  const task = currentTask()
  if (!task || task.caseId !== caseId || !task.threadId) {
    return Promise.reject(new Error('请先打开这份产物所属的任务'))
  }
  const host = Array.from(document.querySelectorAll<HTMLElement>('#stream-in [data-work-task]'))
    .find(el => el.dataset.workTask === task.id)
  if (host) saveStreamSnapshot(host.innerHTML, task.id)
  putRequest({
    protoId: task.protoId, sandboxId: task.caseId, qn: -1,
    qLabel: label || '解题代码', caseTitle: task.title,
    codeName: path.split('/').pop() || path, artifactPath: path,
    instruction: `打开 ${path}`, source: 'replay', at: Date.now(),
  })
  return router.push('/sandbox/editor/' + encodeURIComponent(task.caseId))
}
