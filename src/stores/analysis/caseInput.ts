import { precheckFiles, uploadAttachment } from '@/api/attachment'
import { AGENT_ID } from '@/config'
import { builtinProblem, type BuiltinAttachment } from '@/data/problemStatement'


/**
 * 一个附件条目。
 *
 * 两种来源：① 内置题面里点名、但只有名字的（`uploaded` 为空，提示词照旧写「内容未提供」）；
 * ② 用户真上传到本会话工作区的（`uploaded: true`，提示词要如实写「已提供」）。
 * 这个标记决定提示词与页内文案怎么措辞，不能靠猜 —— 见 analysisRun.buildAnalysisPrompt。
 */
export interface CaseAttachment extends BuiltinAttachment {
  uploaded?: boolean
  /**
   * 这份文件在本题里扮什么角色。
   *
   *   'problem' —— 题目文件：题面本身。用户没在输入框写题面时，题目要求全在这里，
   *                提示词要请智能体先读它。
   *   'data'    —— 数据附件：补充材料，题面另有出处。
   * 缺省（内置题面里点名的那几个）按 'data' 对待。
   */
  role?: AttachKind
}

/** 上传槽的两类文件：题目文件与数据附件 */
export type AttachKind = 'problem' | 'data'

/** 一次分析的题面与元信息 */
export interface CaseRef {
  protoId: string
  /**
   * **站点这一侧的会话键**，不是智能体的 case_id。
   *
   * 只有两个用途：分配 threadId、在产物树里优先精确匹配。
   * 智能体那边按自己的口径另起 case_id（`YYYYMMDD_题目标识_短随机码`），
   * 所以产物**不能只靠这个值去找** —— 见 analysisRun.findArtifactByTail 的回退匹配。
   * 形如 `2026-C` / `user-xxxx`，需匹配 ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$。
   */
  caseId: string
  title: string
  text: string
  source: 'builtin' | 'user'
  attachments: CaseAttachment[]
}

/**
 * 用户自己输入的那道题也要一个合规的 case_id。
 *
 * 这里用的是一个**纯前端、只需稳定**的短哈希 —— 它不参与任何跨语言一致性校验，
 * 只要求「同一段题面得到同一个目录名」。所以可以就地算，不必像 agentId 那样
 * 写成常量 + 校验脚本（那类值的纪律见 config/index.ts 的注释）。
 */
function shortHash(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** 题面短到一定程度就不值得送模型（多半是标题而不是题目） */
const MIN_USER_TEXT = 20

/**
 * 判断当前这道题该用哪份题面。
 *
 * 四种情况：
 *   1. 题库里登记了内置题面的真题 → 用内置题面（真实公开材料）
 *   2. 用户从首页输入框自己写的题 → 用用户那段文本
 *   3. **只传了题目文件**（`paperAsProblem` 为真且首页有待上传/已上传的题目文件）
 *      → 题面正文由文件承担：这里给一个稳定会话键与标题，`text` 留空，
 *        提示词那边会写明「题面在文件里，先读它」
 *   4. 其余（题库真题但没有内置题面 / 输入太短 / 两者都没有）→ 返回 null，走内置剧本
 *
 * 第 4 个参数由桥接层给出（`attachHasProblem('home')`）—— 只有首页入口可能为真；
 * 从详情页进来用的始终是题库题面。之所以不让本函数自己去读暂存区：暂存区是
 * 模块私有状态，摆到参数上，调用点与判定条件在同一处看得见。
 */
export function resolveCase(
  protoId: string | null,
  title: string,
  fromDetail: boolean,
  paperAsProblem = false,
  /** 刷新后的兜底：开题那一刻记下的题目文件名列表（附件暂存区已空时用它） */
  paperNamesFallback: string[] = [],
): CaseRef | null {
  const builtin = fromDetail ? builtinProblem(protoId) : null
  if (builtin) {
    return {
      protoId: builtin.protoId,
      // caseId 原由 problemMap 提供（p3 → 2026-C）；该映射表已随沙箱侧重构删除，
      // 改由题目自带。值不变，已有产物照旧读得回来。
      caseId: builtin.caseId || 'builtin-case',
      title: builtin.title,
      text: builtin.text,
      source: 'builtin',
      attachments: builtin.attachments,
    }
  }

  const typed = (title || '').trim()
  if (fromDetail) return null

  /* 题面来自题目文件：首页暂存区还有就用实时的；刷新后暂存区没了，
     就用开题那一刻持久化下来的文件名列表（同一份文件 ⇒ 同一个 caseId）。 */
  const papers = paperAsProblem ? problemFiles('home') : []
  const names = papers.map((f) => f.name)
  const paperNames = names.length ? names : paperNamesFallback.filter((n) => !!n)
  const hasTyped = typed.length >= MIN_USER_TEXT
  if (!hasTyped && !paperNames.length) return null

  if (hasTyped) {
    return {
      protoId: '',
      caseId: `user-${shortHash(typed)}`,
      title: typed.slice(0, 40),
      text: typed,
      source: 'user',
      attachments: [],
    }
  }

  /* 题面来自题目文件。会话键用文件名列表算 —— 与「同一段题面得到同一个目录名」
     同一个性质：文件不变，会话就稳定，刷新后还能接回产物。 */
  return {
    protoId: '',
    caseId: `user-${shortHash(`paper:${paperNames.join('|')}`)}`,
    title: problemTitle('home') || paperNames[0] || '',
    text: '',
    source: 'user',
    attachments: [],
  }
}

/* ── 待上传附件（用户在首页/工作台真选的文件）───────────────────────────── */

/**
 * 选文件与上传是两件事，中间要有个暂存区。
 *
 * 原因：上传必须落在「本次分析那个会话」里，而会话是由 caseId 决定的、caseId
 * 又是由题面算出来的 —— 用户在首页选文件那一刻，caseId 还不存在。所以：
 *   - home 入口：先留着，点「开始演易」时随 start() 一起传
 *   - work 入口：题目已经定了，当场传到本题会话
 * 两个入口各存一份，不共用一个槽（否则在工作台选的文件会跟着下一道题走）。
 */
export type AttachScope = 'home' | 'work'

export interface HeldFile {
  /** 前端稳定键：待上传用序号+文件名，已上传用后端给的附件 ref */
  key: string
  name: string
  uploaded: boolean
  /** 正在传 —— 首次开题要先登记会话再传，这段时间界面得看得见 */
  uploading?: boolean
  /** 题目文件还是数据附件 —— 决定附件条上打不打「题目」标、提示词怎么写 */
  kind: AttachKind
}

/** 暂存项：文件本身 + 它被选进来的那个入口类型 */
interface HeldEntry {
  file: File
  kind: AttachKind
  order: number
}

export const heldFiles: Record<AttachScope, HeldEntry[]> = { home: [], work: [] }
export const heldUploaded: Record<AttachScope, CaseAttachment[]> = { home: [], work: [] }
const attachmentScopes = ['home', 'work'] as const
const uploading = new Map<HeldEntry, { signal?: AbortSignal }>()
const isUploading = (entry: HeldEntry): boolean => uploading.has(entry) && !uploading.get(entry)?.signal?.aborted
const attachmentOrder = new WeakMap<CaseAttachment, number>()
const compareAttachmentOrder = (a: CaseAttachment, b: CaseAttachment): number =>
  (attachmentOrder.get(a) ?? -1) - (attachmentOrder.get(b) ?? -1)

export function uploadedForAnalysis(): CaseAttachment[] {
  return [...heldUploaded.home, ...heldUploaded.work].sort(compareAttachmentOrder)
}
let nextOrder = 0

/**
 * 没过校验的文件（白名单 / 体积）。
 *
 * 这一条得留着，不能只靠一句一闪而过的 toast：用户选完看到"没反应"，
 * 会以为文件已经交出去了，转头就来问"智能体怎么读不到"。
 */
export interface RejectedFile {
  key: string
  name: string
  reason: string
}
const heldRejected: Record<AttachScope, RejectedFile[]> = { home: [], work: [] }

/**
 * 已上传附件的原始 `File`（按 attachment_id 存）。
 *
 * 为什么非留不可：`uploadHeld` 成功后文件就被移出待上传区、`File` 随之失去引用；
 * 而**单问深挖跑在独立会话（`-q1`..`-q4`）**，智能体的文件工具锚定在本会话目录 ——
 * 全局那次传上去的文件在那一问的会话里根本不存在，只能重传一份过去。
 * 没有原始 File 就没法重传，于是提示词里只能写「未提供」，用户看到的就是
 * 「我明明传了，它却读不到」。
 */
export const uploadedBlobs: Record<AttachScope, Map<string, { file: File; kind: AttachKind }>> = {
  home: new Map(),
  work: new Map(),
}

type AttachmentDraft = Record<AttachScope, {
  pending: HeldEntry[]
  uploaded: CaseAttachment[]
  blobs: typeof uploadedBlobs.home
}>
const drafts = new Map<string, AttachmentDraft>()
let taskKey = ''
const taskHomeFiles = new Set<HeldEntry>()

export function detachTaskAttachments(): void {
  if (!taskKey) return
  const collect = (scope: AttachScope) => {
    // 在首页新选的文件还没归到旧任务，保留给下一次开题。
    const pending = scope === 'home' ? heldFiles.home.filter(entry => taskHomeFiles.has(entry)) : heldFiles.work
    const draft = { pending, uploaded: heldUploaded[scope], blobs: uploadedBlobs[scope] }
    heldFiles[scope] = scope === 'home' ? heldFiles.home.filter(entry => !taskHomeFiles.has(entry)) : []
    heldUploaded[scope] = []
    uploadedBlobs[scope] = new Map()
    return draft
  }
  const draft = { home: collect('home'), work: collect('work') }
  if (attachmentScopes.some(scope => draft[scope].pending.length || draft[scope].uploaded.length)) {
    drafts.set(taskKey, draft)
  }
  taskKey = ''
  taskHomeFiles.clear()
}

export function activateTaskAttachments(key: string, takeHome = false): void {
  if (key !== taskKey) {
    detachTaskAttachments()
    const draft = drafts.get(key)
    taskKey = key
    if (draft) {
      drafts.delete(key)
      for (const scope of attachmentScopes) {
        heldFiles[scope] = [...draft[scope].pending, ...heldFiles[scope]]
        heldUploaded[scope] = draft[scope].uploaded
        uploadedBlobs[scope] = draft[scope].blobs
      }
      for (const entry of draft.home.pending) taskHomeFiles.add(entry)
    }
  }
  if (takeHome) for (const entry of heldFiles.home) taskHomeFiles.add(entry)
}

/** 选文件：先过白名单与体积，通过的留下来（kind 记录它算题目还是附件） */
export function holdFiles(
  scope: AttachScope,
  files: File[],
  kind: AttachKind = 'data',
  maxBytes?: number,
): { accepted: number; rejected: string[] } {
  const { accepted, rejected } = precheckFiles(files, maxBytes)
  if (accepted.length) heldFiles[scope] = [...heldFiles[scope], ...accepted.map((file) => ({ file, kind, order: nextOrder++ }))]
  if (rejected.length) {
    const stamp = Date.now()
    heldRejected[scope] = [
      ...heldRejected[scope],
      ...rejected.map((r, i) => ({ key: `bad-${stamp}-${i}-${r.file.name}`, name: r.file.name, reason: r.message })),
    ]
  }
  return { accepted: accepted.length, rejected: rejected.map((r) => r.message) }
}

/** 没过校验的那几个（供附件条如实标出来） */
export function rejectedList(scope: AttachScope): RejectedFile[] {
  return heldRejected[scope]
}

/** 用户点掉一条没通过的提示 */
export function dropRejected(scope: AttachScope, key: string): void {
  heldRejected[scope] = heldRejected[scope].filter((x) => x.key !== key)
}

/** 当前挂着的附件（待上传在前、已上传在后），给 UI 画附件条用 */
export function heldList(scope: AttachScope): HeldFile[] {
  return [
    ...heldUploaded[scope].map((a) => ({
      key: a.attachment_id,
      name: a.name,
      uploaded: true,
      kind: a.role ?? 'data',
    })),
    ...heldFiles[scope].map((e, i) => ({
      key: `pending-${i}-${e.file.name}`,
      name: e.file.name,
      uploaded: false,
      uploading: isUploading(e),
      kind: e.kind,
    })),
  ]
}

/** 题目文件（含已上传的）—— 只有它们算题面来源 */
export function problemFiles(scope: AttachScope): HeldFile[] {
  return heldList(scope).filter((f) => f.kind === 'problem')
}

/**
 * 这个入口有没有题目文件。
 *
 * 用来回答「只传了题目文件、一个字没写，能不能开始演易」—— 能。
 * 题面的正文由文件承担（见 resolveCase 的 paperAsProblem）。
 */
export function hasProblemFile(scope: AttachScope): boolean {
  return heldList(scope).some((f) => f.kind === 'problem')
}

/** 题目文件的显示名（去扩展名）—— 只传了题目文件时，用它当工作台标题 */
export function problemTitle(scope: AttachScope): string {
  const hit = heldList(scope).find((f) => f.kind === 'problem')
  if (!hit) return ''
  const stem = hit.name.replace(/\.[^.]+$/, '').trim()
  return (stem || hit.name).slice(0, 60)
}

/** 已上传的那几个（拼请求时用） */
export function uploadedOf(scope: AttachScope): CaseAttachment[] {
  return heldUploaded[scope]
}

/** 清空。不传 scope 就清两个入口 */
export function resetHeld(scope?: AttachScope): void {
  if (!scope) {
    drafts.clear()
    taskKey = ''
    taskHomeFiles.clear()
  }
  const targets = scope ? [scope] : attachmentScopes
  for (const s of targets) {
    heldFiles[s] = []
    heldUploaded[s] = []
    heldRejected[s] = []
    uploadedBlobs[s].clear()
  }
}

/**
 * 真上传：把暂存区里那几个文件送进 threadId 对应的会话工作区。
 *
 * 不抛异常 —— 返回没传上去的原因列表，由调用方如实告诉用户。
 * 少一个附件不该把整条分析通道拖垮：传上去几个就用几个。
 */
export function uploadHeld(scope: AttachScope, threadId: string, signal?: AbortSignal): Promise<string[]> {
  return uploadHeldBatch([scope], threadId, signal)
}

export async function uploadHeldBatch(
  scopes: readonly AttachScope[],
  threadId: string,
  signal?: AbortSignal,
  onProgress?: (uploaded: number, total: number) => void,
): Promise<string[]> {
  const selected = scopes.flatMap(scope => heldFiles[scope]
    .filter(entry => !isUploading(entry))
    .map(entry => ({ scope, entry, failure: '' })))
  const queue = [...selected].sort((a, b) =>
    Number(b.entry.kind === 'problem') - Number(a.entry.kind === 'problem'))
  if (!queue.length) return []

  signal?.throwIfAborted()
  const batch = { signal }
  for (const { entry } of selected) uploading.set(entry, batch)
  let uploaded = 0
  let index = 0
  const worker = async () => {
    while (!signal?.aborted && index < queue.length) {
      const job = queue[index++]
      const { scope, entry } = job
      const { file, kind, order } = entry
      if (!heldFiles[scope].includes(entry)) continue
      try {
        const item = await uploadAttachment(AGENT_ID, threadId, file, signal)
        if (signal?.aborted || !heldFiles[scope].includes(entry)) continue
        const id = item.ref || item.fileName
        const attachment: CaseAttachment = {
          attachment_id: id,
          name: item.fileName,
          media_type: file.type || 'application/octet-stream',
          uploaded: true,
          role: kind,
        }
        attachmentOrder.set(attachment, order)
        heldUploaded[scope].push(attachment)
        // 重试成功的文件也回到原来的选择顺序。
        heldUploaded[scope].sort(compareAttachmentOrder)
        uploadedBlobs[scope].set(id, { file, kind })
        heldFiles[scope] = heldFiles[scope].filter(candidate => candidate !== entry)
        uploaded += 1
        onProgress?.(uploaded, queue.length)
      } catch (error) {
        if (!signal?.aborted) {
          const reason = error instanceof Error ? error.message : '未知原因'
          job.failure = `「${file.name}」上传失败：${reason}`
        }
      }
    }
  }

  try {
    onProgress?.(0, queue.length)
    await Promise.all([worker(), worker()])
    signal?.throwIfAborted()
    return selected.flatMap(job => job.failure ? [job.failure] : [])
  } finally {
    for (const { entry } of selected) {
      if (uploading.get(entry) === batch) uploading.delete(entry)
    }
  }
}

/**
 * 换会话后把已上传的附件搬过去。
 *
 * 会话是文件可见性的边界：旧会话里的 `@uploads/<存储名>` 在新会话里根本不存在，
 * 提示词若照抄旧 ref，智能体会如实回「没有这份文件」。所以一旦换过会话，就用本地
 * 留存的原始 `File` 在新会话里重传一份，并把 `heldUploaded` / `uploadedBlobs` 的键
 * 一起换成新会话的 ref（旧 ref 从这里起作废）。
 *
 * 拿不到原始 `File` 的（刷新或换账号后本地已清空）无从搬运：那种情况下文件本就在
 * 别的账号的会话里，按归属规则本账号也读不到 —— 只能请用户重传。
 */
export async function carryUploaded(threadId: string, signal?: AbortSignal): Promise<string[]> {
  const failed: string[] = []
  for (const scope of attachmentScopes) {
    const entries = [...uploadedBlobs[scope].entries()]
    if (!entries.length) continue
    const next: CaseAttachment[] = []
    const blobs = new Map<string, { file: File; kind: AttachKind }>()
    for (const [previousId, held] of entries) {
      signal?.throwIfAborted()
      try {
        const item = await uploadAttachment(AGENT_ID, threadId, held.file, signal)
        signal?.throwIfAborted()
        const id = item.ref || item.fileName
        const attachment: CaseAttachment = {
          attachment_id: id,
          name: item.fileName,
          media_type: held.file.type || 'application/octet-stream',
          uploaded: true,
          role: held.kind,
        }
        const previous = heldUploaded[scope].find(item => item.attachment_id === previousId)
        if (previous) attachmentOrder.set(attachment, attachmentOrder.get(previous) ?? -1)
        next.push(attachment)
        blobs.set(id, held)
      } catch (e) {
        failed.push(`「${held.file.name}」没能带进新会话：${e instanceof Error ? e.message : '未知原因'}`)
      }
    }
    signal?.throwIfAborted()
    heldUploaded[scope] = next
    uploadedBlobs[scope] = blobs
  }
  return failed
}
