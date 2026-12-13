import { taskScope } from '@/stores/taskScope'
import { taskForCase, setTaskThread } from '@/stores/tasks'
import { forgetThreads, markFreshThread } from '@/utils/analysis/sessionProbe'
import { createUuid } from '@/utils/uuid'


/* ── 会话映射（独立于沙箱那条，互不干扰） ─────────────────────────────── */

const THREAD_KEY = 'smyy.analysis_thread_map'

/**
 * 会话映射必须**按登录用户隔离**，否则会拿到别人的会话。
 *
 * 后端把「会话归属」当权限：owner 只在一次 run 被处理时登记，附件 / 产物接口
 * 一律按 owner 校验，不属于你的会话回 404「会话不存在」（SessionAccessGuard）。
 * 而这份映射落在 localStorage 里、跨登录态保留 —— 换账号后如果 caseId 相同
 * （例如两次都传同一组文件名 → 同一个 `user-<hash>`），就会命中**上一个账号**
 * 分配的 threadId。此时后端对这次 run 只告警不报错（SessionOwnerService 的
 * keep-existing），run 照常 200，附件却在下一步必然 404。
 *
 * key 带上 userId 之后，换账号即换映射空间，各账号只看得见自己的会话。
 */
function threadKey(): string {
  return taskScope.value ? `${THREAD_KEY}.${taskScope.value.key}` : ''
}

export function readThreadMap(): Record<string, string> {
  try {
    if (!threadKey()) return {}
    const raw = localStorage.getItem(threadKey())
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, string>
  } catch {
    // 坏掉就重建，不影响本次会话
  }
  return {}
}

function writeThreadMap(map: Record<string, string>): void {
  try {
    if (!threadKey()) return
    localStorage.setItem(threadKey(), JSON.stringify(map))
  } catch {
    // 隐私模式：本次会话仍能用，只是刷新后换会话
  }
}

/** 前缀必须是 main-：后端按它识别「前端新建的会话」 */
function newThreadId(): string {
  const id = `main-${createUuid()}`
  /* 记进白名单：这会话后端还没登记（登记发生在第一次 run 被处理时），
     会话探活要跳过列表判定，免得把它误判成「不是我的会话」而白换一条 */
  markFreshThread(id)
  return id
}

export function threadOf(caseId: string, taskId?: string): string {
  const task = taskForCase(caseId, taskId)
  if (task) {
    if (task.threadId) return task.threadId
    const tid = newThreadId()
    if (!setTaskThread(task.id, tid)) throw new Error('任务会话绑定失败')
    return tid
  }
  if (taskId) throw new Error('任务已失效或不属于当前账号')
  if (!taskScope.value) throw new Error('请先登录智能体平台')
  const map = readThreadMap()
  if (map[caseId]) return map[caseId]
  const tid = newThreadId()
  writeThreadMap({ ...map, [caseId]: tid })
  return tid
}

/**
 * 丢掉 caseId 现有的 threadId，换一个全新的（并写回映射）。
 *
 * 用在拿到 404「会话不存在」之后：那说明这个 threadId 已被别的账号登记过
 * （换账号后残留的旧映射），本账号永远写不进去。换新 id 后本账号就是它的
 * 第一个 owner —— 上一轮想上传的附件也才有着落。
 *
 * 代价：旧会话里的产物不再被本账号读到。但那些产物本来就读不到（同样 404），
 * 所以这是纯改善。
 */
export function rotateThread(caseId: string, taskId?: string): string {
  const tid = newThreadId()
  const task = taskForCase(caseId, taskId)
  if (task) {
    if (!setTaskThread(task.id, tid)) throw new Error('任务会话绑定失败')
    return tid
  }
  if (taskId || !taskScope.value) throw new Error('任务已失效或不属于当前账号')
  writeThreadMap({ ...readThreadMap(), [caseId]: tid })
  return tid
}

/**
 * 会话被硬删（后端 `POST …/clear` 置墓碑）后，清掉本地对它的全部记忆。
 *
 * 两处都得清：① `sessionProbe` 的「刚新建」白名单会永久放行墓碑会话（同页面删完再输同一题
 * 就是这条路）；② `caseId → threadId` 映射留着会让下次输入同一道题又指回同一座墓碑。
 * 清掉映射后，同一题面会由 `threadOf` 派生一条全新会话。
 */
export function forgetSessions(ids: readonly string[]): void {
  const drop = new Set(ids.filter(Boolean))
  if (!drop.size) return
  for (const id of drop) sessionReady.delete(id)
  const map = readThreadMap()
  let dirty = false
  for (const [caseId, tid] of Object.entries(map)) {
    if (drop.has(tid)) {
      delete map[caseId]
      dirty = true
    }
  }
  if (dirty) writeThreadMap(map)
  forgetThreads([...drop])
}

/**
 * 会话键 → threadId 的对外只读口。
 *
 * S2（动画）/ S3（代码）与 S1 跑在**同一个会话**里：智能体只有在本会话空间内
 * 才能按相对路径读到 S1 落盘的分析产物。两个后续通道一律经这里取同一个 thread，
 * 不得自己再开映射（会分叉会话，产物互不可见）。
 */
export function threadIdOf(caseId: string, taskId?: string): string {
  return threadOf(caseId, taskId)
}

/* ── 会话登记（上传附件的前置条件）───────────────────────────────────────── */

/**
 * 会话归属是**一次 run 被处理时才登记**的，附件接口按归属校验。
 *
 * 后端在模型调用**之前**就 ensureSessionDir + record（见
 * PlatformAguiRuntimeContextResolver），没登记的会话一律 404「会话不存在」。
 * 也就是说：第一次开一道新题时，会话还不存在，直接传附件必然失败。
 *
 * 办法：先用一条极短的 run 把会话登记下来，等它跑完再上传。
 * 不能与正式 run 并发 —— 平台对同一会话有 run 互斥守卫（已有 run 在跑时 409）。
 *
 * 只在真的选了附件时才会走到这里：没选附件的老路径一次调用都不多。
 */
export const sessionReady = new Set<string>()
