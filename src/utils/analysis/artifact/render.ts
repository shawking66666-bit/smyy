/**
 * 产物卡渲染层
 *
 * 只做一件事：把产物树拍平成一列文件，画成**站点风格**的卡片墙。
 * 不做像素级复刻平台那套深色卡片 —— 配色一律沿用站点（青绿主色 / 墨色文字 / 浅底），
 * 与 live 那条通道同一个口径。
 *
 * 两条纪律：
 *   ① **只列主要产物**
 *      过程件（`truth/*` 契约、运行说明、依赖清单、上传的原题附件）不进清单；
 *      名字一律换成中文短名（全局分析 / 问题一代码），原文件名只在悬停提示里。
 *      过滤与改名都在 `pickMainFiles` / `labelOf` 两个纯函数里，可单测。
 */

import type { ArtifactNode } from '@/types/sandbox'
import { documentRoleOf, documentVersion, documentState } from './document'
import { artifactFileName, logicalArtifactPath, compareArtifactVersions, artifactVersion, isMarkdownArtifact } from './file'
import { solutionCodeRole } from '../../solutionCode'

/** 一个要上屏的产物文件 */
export interface ArtifactFile {
  name: string
  /** 相对路径；点开预览时原样回传（见 sandbox/api/artifact.ts 的硬约束） */
  path: string
  size: number
  updatedAt: number
  /** 合并树中的目录位置，不含文件定位使用的会话路由前缀。 */
  logicalPath?: string
  analysisVisibility?: 'complete' | 'initial' | 'unverified' | 'historical'
}

/**
 * 产物树 → 文件列表。
 *
 * **保留接口给的顺序**（每层「目录优先、名称升序」），深度优先展开 ——
 * 这样同一批产物（`analysis/` 那几个、`truth/` 那几个）会连在一起，
 * 不需要额外排序，也就不必引入「谁更重要」这种判断。
 */
export function flattenFiles(nodes: ArtifactNode[] | null | undefined): ArtifactFile[] {
  const out: ArtifactFile[] = []
  const walk = (list: ArtifactNode[], directory = ''): void => {
    for (const n of list) {
      if (n.type === 'dir') {
        if (n.children?.length) walk(n.children, directory + n.name + '/')
        continue
      }
      out.push({ name: n.name, path: n.path, logicalPath: directory ? directory + artifactFileName(n) : n.path, size: n.size ?? 0, updatedAt: n.updatedAt ?? 0 })
    }
  }
  if (Array.isArray(nodes)) walk(nodes)
  return out
}

export function esc(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 文件大小：`12.1 KB` 这种口径（1024 进制、一位小数），与截图一致 */
export function fmtSize(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * 扩展名 → 图标。**按「打开它要什么工具」分色**，不按智能体业务分：
 * 文档＝青绿、代码/结构化＝青蓝、表格＝绿、图片＝暖金、PDF＝砖红、其余＝灰。
 */
const EXT_ICON: Record<string, { text: string; tone: string }> = {
  md: { text: 'M', tone: 'doc' },
  markdown: { text: 'M', tone: 'doc' },
  txt: { text: 'TXT', tone: 'doc' },
  rst: { text: 'TXT', tone: 'doc' },
  docx: { text: 'W', tone: 'doc' },
  doc: { text: 'W', tone: 'doc' },
  json: { text: '{}', tone: 'code' },
  jsonl: { text: '{}', tone: 'code' },
  yaml: { text: '{}', tone: 'code' },
  yml: { text: '{}', tone: 'code' },
  py: { text: 'PY', tone: 'code' },
  js: { text: 'JS', tone: 'code' },
  ts: { text: 'TS', tone: 'code' },
  java: { text: 'JV', tone: 'code' },
  sh: { text: 'SH', tone: 'code' },
  html: { text: '<>', tone: 'code' },
  css: { text: '{}', tone: 'code' },
  ipynb: { text: 'NB', tone: 'code' },
  csv: { text: 'CSV', tone: 'sheet' },
  tsv: { text: 'CSV', tone: 'sheet' },
  xlsx: { text: 'X', tone: 'sheet' },
  xls: { text: 'X', tone: 'sheet' },
  png: { text: 'IMG', tone: 'img' },
  jpg: { text: 'IMG', tone: 'img' },
  jpeg: { text: 'IMG', tone: 'img' },
  webp: { text: 'IMG', tone: 'img' },
  svg: { text: 'SVG', tone: 'img' },
  pdf: { text: 'PDF', tone: 'pdf' },
}

function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i < 0 ? '' : name.slice(i + 1).toLowerCase()
}

export function iconOf(name: string): { text: string; tone: string } {
  return EXT_ICON[extOf(name)] ?? { text: '·', tone: 'bin' }
}

/* ── 主要产物：过滤 + 中文短名───────────────────────
   用户原话：「产物进行过滤，只要任务主要产物，比如说全局分析只要全局分析的文件；
   然后产物名字也简单做一下修改，全局分析的文件就叫全局分析，问题一的代码就叫问题一代码」。

   两条规则分开写，改一条不影响另一条：
     ① **过滤**（`pickMainFiles`）：只留分析、动画、代码、结果、论文五类。
        契约文件（`truth/*`）、运行说明、
        依赖清单、上传的原题附件一律不列（它们不是产物，是过程件）。
     ② **改名**（`labelOf`）：按「哪一问 + 什么类型」拼中文短名，原文件名降级成
        悬停提示里的副标题 —— 智能体起的文件名（`q01_m01_a01/main.py`）对用户没有意义。
   ────────────────────────────────────────────────────────────────────────── */

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

/** 路径里的问题号（0 基）；认不出来返回 -1 */
function qIndexOf(path: string): number {
  const p = String(path).replace(/\\/g, '/').toLowerCase()
  const m = /(?:^|\/)(?:run[_-])?q(\d{1,2})(?:[._\-\/]|$)/.exec(p)
  if (!m) return -1
  const n = Number(m[1])
  return Number.isFinite(n) && n > 0 ? n - 1 : -1
}

function qCn(qi: number): string {
  return qi >= 0 ? CN_NUM[qi] ?? String(qi + 1) : ''
}

/** 过程件 / 辅助件：不进「主要产物」 */
const NOISE_NAME = /^(requirements\.txt|expected_outputs\.json|analysis_result\.json|_result_animation_manifest\.json|state\.json|selection\.json|candidate_models\.json|readme(\S*)?\.(?:md|markdown)|(?:agents|skill)\.(?:md|markdown)|\.ds_store|(?:inventory|input_digest|digest|facts|delivery|backfill_list|paper_tables)(?:[_\-.].*)?)$/i
/* `logs/` 是校验、探针、审计的日志（q01_validate.txt 之类）：扩展名是 .txt，
   但它是过程记录不是分析稿 —— 不收进来，否则「分析」一栏里混进一堆日志，
   名字还都塌成「全局分析 / 问题一分析」，跟真的分析稿分不出来。 */
const NOISE_DIR = /\/(truth|input|uploads|logs|qa|__pycache__|selftest|process|tmp|cache|_lifecycle)\//i

function isNoise(f: ArtifactFile): boolean {
  if (f.analysisVisibility === 'initial') return true
  const p = String(f.path).replace(/\\/g, '/')
  if (NOISE_NAME.test(artifactFileName(f))) return true
  if (/\/(?:paper\/draft_v[^/]+|polish\/polished)\.md$/i.test('/' + p)) return true
  if (NOISE_DIR.test('/' + p.replace(/^\/+/, ''))) return true
  if (/(?:^|\/)code\/data\//i.test(p)) return true
  return false
}

/** 主要产物的类型（决定图标配色与排序） */
type MainKind = 'analysis' | 'paper' | 'paper-outline' | 'backfill' | 'paper-tables' | 'code' | 'anim' | 'result' | 'other'

export type ArtifactCategory = 'analysis' | 'anim' | 'code' | 'result' | 'paper'
export const ARTIFACT_CATEGORIES: Record<ArtifactCategory, string> = {
  analysis: '分析', anim: '动画', code: '代码', result: '结果', paper: '论文',
}
export const ARTIFACT_FILTERS = { all: '全部', ...ARTIFACT_CATEGORIES, markdown: 'Markdown 文件', history: '历史版本' }
export type ArtifactFilter = keyof typeof ARTIFACT_FILTERS

function matchesArtifactFilter(file: ArtifactFile, filter: ArtifactFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'history') return false
  if (filter === 'markdown') return isMarkdownArtifact(artifactFileName(file))
  return categoryOf(file) === filter
}

export function categoryOf(f: ArtifactFile): ArtifactCategory | null {
  const kind = kindOf(f)
  if (kind === 'paper-outline') return 'paper'
  return kind in ARTIFACT_CATEGORIES ? kind as ArtifactCategory : null
}

export interface MainFile extends ArtifactFile {
  /** 上屏用的中文短名（原文件名进 title） */
  label: string
  /** 动画保留原名。其他产物按短名和原扩展名生成下载名。 */
  dlName: string
  /** 副行补充（短名撞车时才给原文件名，让两张同名卡在屏上也能分辨） */
  hint: string
  kind: MainKind
  revisionLabel?: string
}

export function isAnimationArchive(path: string): boolean {
  return /(?:^|[\\/])animation(?:[\\/][^\\/]+)*[\\/]animation-offline\.zip$/i.test(path)
}

function kindOf(f: ArtifactFile): MainKind {
  const p = String(f.path).replace(/\\/g, '/').toLowerCase()
  const ext = extOf(artifactFileName(f))
  if (/\/paper\/paper[^/]*_source\.zip$/.test(p)) return 'paper'
  const role = documentRoleOf(f)
  if (role) return role
  if (/\/results?\//.test(p) && /^(md|markdown|txt|rst|docx?|pdf|json|tsv)$/.test(ext)) return 'result'
  if (ext === 'py' || ext === 'ipynb' || ext === 'js' || ext === 'm' || ext === 'r') return 'code'
  if (ext === 'html' || ext === 'htm' || isAnimationArchive(f.path)) return 'anim'
  if (ext === 'csv' || ext === 'xlsx' || ext === 'xls' || ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'svg') {
    return /\/results?\//.test(p) || ext === 'csv' || ext === 'xlsx' || ext === 'xls' ? 'result' : 'result'
  }
  return 'other'
}

/**
 * 分析类里**另有专名**的那几份（都曾被一律叫成「全局分析」，三张卡一模一样）。
 *
 * 只是改名，不删：它们在库里是不同阶段的不同文档 —— `inventory` 是第一段快速盘点、
 * `input_digest` 是题面与附件的输入摘要，都给一个一眼能认的名字，谁都不丢。
 */
const ANALYSIS_ALIAS: Record<string, string> = {
  inventory: '快速盘点',
  input_digest: '输入摘要',
  digest: '输入摘要',
  facts: '事实清单',
}

/** 中文短名：全局分析 / 问题一分析 / 问题一代码 / 问题一动画 / 问题一结果 */
export function labelOf(f: ArtifactFile): string {
  const kind = kindOf(f)
  const name = artifactFileName(f)
  if (/_source\.zip$/i.test(name) && kind === 'paper') return '论文 LaTeX 源码包'
  const qi = qIndexOf(f.path) >= 0 ? qIndexOf(f.path) : qIndexOf(name)
  const cn = qCn(qi)
  if (kind === 'paper-outline') {
    const version = documentVersion(name)
    return '论文初稿框架' + (version ? ' v' + version : '')
  }
  if (kind === 'paper' || kind === 'backfill') {
    const version = documentVersion(name)
    const status = /(?:^|[_\-.])SELFTEST(?:[_\-.]|$)/i.test(name) ? '自检版'
      : /(?:^|[_\-.])PARTIAL(?:[_\-.]|$)/i.test(name) ? '未完成' : ''
    return [kind === 'paper' ? '论文稿' : '待回填清单', version ? 'v' + version : '', status].filter(Boolean).join(' ')
  }
  if (kind === 'paper-tables') return '论文表格'
  if (kind === 'analysis') {
    const alias = ANALYSIS_ALIAS[stemOf(name).toLowerCase()]
    if (alias) return cn ? `问题${cn}${alias}` : alias
    return cn ? `问题${cn}分析` : '全局分析'
  }
  if (kind === 'code') return cn ? `问题${cn}代码` : '解题代码'
  if (kind === 'anim') {
    if (isAnimationArchive(f.path)) return '整套离线动画'
    if (name === '核验结果动画.html') return '核验结果动画'
    return cn ? `问题${cn}动画` : '可视化演示'
  }
  if (kind === 'result') return cn ? `问题${cn}结果` : '结果文件'
  return isMarkdownArtifact(name) ? name.replace(/\.[^.]+$/, '') : f.name
}

const KIND_RANK: Record<MainKind, number> = { analysis: 0, anim: 1, code: 2, result: 3, 'paper-outline': 4, paper: 5, backfill: 6, 'paper-tables': 7, other: 8 }

/** 去掉版本号的文件名主干 —— 同一份稿子的不同版本靠它归组（analysis_v1.0 / v1.1 → analysis） */
function stemOf(name: string): string {
  return logicalArtifactPath(name).replace(/\.[^.]+$/, '')
}

/** 同一稿件可以直接落在问目录，也可以落在它的 analysis/ 子目录。 */
function isPolished(f: ArtifactFile): boolean {
  const role = documentRoleOf(f)
  return (role === 'analysis' || role === 'paper') && /(?:^|[_. -])(?:polished|润色版|润色稿)(?=[_. -]|$)/i.test(artifactFileName(f))
}

export function artifactIdentity(f: ArtifactFile): string {
  const identity = baseArtifactIdentity(f)
  return isPolished(f) ? identity + '|polished' : identity
}

function baseArtifactIdentity(f: ArtifactFile): string {
  const kind = kindOf(f)
  const path = logicalArtifactPath(f.logicalPath ?? f.path).replace(/\.(md|markdown)$/i, '.md')
    .replace(/[_ .-](?:polished|润色版|润色稿)(?=\.[^.]+$)/i, '')
  const scope = artifactScope(path)
  if (kind === 'analysis') return `${kind}|${scope}|${qIndexOf(path)}|${extOf(path)}`
  if (kind === 'code') return `${kind}|${scope}|${qIndexOf(path)}`
  // code/results 是运行目录中的结果副本，与案例根 results 使用同一身份。
  return kind + '|' + path.replace(/(^|\/)code\/results?\//i, '$1results/').replace(/(^|\/)result\//i, '$1results/')
}

function artifactScope(path: string): string {
  const match = /(?:^|\/)(?:analysis|questions|code|results?|animation|paper|polish)(?:\/|$)/i.exec(path)
  return match ? path.slice(0, match.index) : path.slice(0, path.lastIndexOf('/'))
}

function codePriority(f: ArtifactFile): number {
  const name = stemOf(artifactFileName(f)).toLowerCase()
  if (/(?:^|[_-])(?:write|export|plot|helper|utils?|units|common|config)(?:[_-]|$)/.test(name)) return -1
  if (solutionCodeRole(logicalArtifactPath(f.path)) === 'questionEntry') return 5
  if (name === 'main') return 4
  if (/^q\d+[_-]model$/.test(name)) return 3
  if (name === 'run') return 2
  return 1
}

function preferArtifact(next: ArtifactFile, prev: ArtifactFile): boolean {
  const authority = Number(next.analysisVisibility === 'complete') - Number(prev.analysisVisibility === 'complete')
  return (authority || compareArtifactVersions(next.path, prev.path) || next.updatedAt - prev.updatedAt ||
    prev.path.length - next.path.length || prev.path.localeCompare(next.path)) > 0
}

/**
 * 产物列表 → **主要产物**列表。
 *
 * 代码每问只保留主入口；同一入口按版本和更新时间更新。
 *
 * Markdown 原稿保留实际文件名。其他格式仍需匹配主要产物类别。
 */
export function pickMainFiles(files: ArtifactFile[], history = false): MainFile[] {
  const latest = new Map<string, MainFile>()
  const versions = new Map<string, MainFile>()
  for (const f of files) {
    if (!f || !f.name || isNoise(f)) continue
    const kind = kindOf(f)
    if (!categoryOf(f) && !isMarkdownArtifact(artifactFileName(f))) continue
    if (kind === 'code' && codePriority(f) < 0) continue
    const key = artifactIdentity(f)
    const version = artifactVersion(f.path)
    const out: MainFile = { ...f, kind, label: labelOf(f), dlName: '', hint: '' }
    const versionKey = key + '|' + version
    const newer = (prev: MainFile | undefined) => !prev || (
      (kind === 'code' ? codePriority(f) - codePriority(prev) : 0) || (preferArtifact(f, prev) ? 1 : -1)
    ) > 0
    if (f.analysisVisibility !== 'historical' && newer(latest.get(key))) latest.set(key, out)
    if (newer(versions.get(versionKey))) versions.set(versionKey, out)
  }
  const previous = [...versions.values()].filter(file => {
    const current = latest.get(artifactIdentity(file))
    return file.analysisVisibility === 'historical' || (current && compareArtifactVersions(file.path, current.path) < 0)
  })
  const kept = history ? previous : [...latest.values()]
  for (const f of kept) {
    const version = artifactVersion(f.path)
    f.revisionLabel = version && documentVersion(f.label) !== version ? 'v' + version : ''
  }

  /* 同一类里按问题号排，类别按用户的五类顺序排列。 */
  kept.sort((a, b) => {
    const ka = KIND_RANK[a.kind] - KIND_RANK[b.kind]
    if (ka) return ka
    const qa = qIndexOf(a.path)
    const qb = qIndexOf(b.path)
    if (qa !== qb) return qa - qb
    return a.label.localeCompare(b.label, 'zh')
  })

  /* 落盘名：短名 + 原扩展名。**短名撞车时必须带上原文件名** —— 全局稿与逐问稿都叫
     analysis_v1.0.md，若两份都按短名落盘，用户下载回来就是一堆同名文件，回看时
     分不清哪份是哪份；撞车时顺带把原名标在卡片副行，屏上也能分辨。 */
  const dup = new Map<string, number>()
  for (const f of kept) dup.set(f.label, (dup.get(f.label) ?? 0) + 1)
  for (const f of kept) {
    const name = artifactFileName(f)
    const ext = extOf(name) ? '.' + extOf(name) : ''
    const stem = name.replace(/\.[^.]+$/, '')
    const same = (dup.get(f.label) ?? 0) > 1
    const downloadLabel = f.revisionLabel ? f.label + ' - ' + f.revisionLabel : f.label
    // HTML 的相对链接按生成时的文件名解析。
    f.dlName = f.kind === 'anim' ? name : same ? `${downloadLabel}-${stem}${ext}` : `${downloadLabel}${ext}`
    f.hint = same ? stem : ''
  }
  return kept
}

/** 一张文件卡（`data-path` / `data-label` / `data-dl` 是给桥接层做事件委托用的，路径原样） */
export function cardHTML(f: ArtifactFile, label?: string, dlName?: string, hint?: string, revisionLabel?: string, key = artifactIdentity(f)): string {
  const name = artifactFileName(f)
  const ic = iconOf(name)
  const sub = fmtSize(f.size) + (hint ? ' · ' + hint : '')
  const status = documentState(f)
  const preview = (
    '<button type="button" class="art-item" data-art-key="' + esc(key) + '" data-path="' + esc(f.path) + '" title="' + esc(f.path) + '"' +
    ' data-label="' + esc(label || f.name) + '" data-dl="' + esc(dlName || name) + '">' +
    '<span class="art-ico ' + ic.tone + '">' + esc(ic.text) + '</span>' +
    '<span class="art-meta"><b>' + esc(label || f.name) + '</b><em>' + esc(sub) + '</em>' +
    (revisionLabel ? '<span class="art-status">' + esc(revisionLabel) + '</span>' : '') +
    (status ? '<span class="art-status">' + esc(status) + '</span>' : '') + '</span>' +
    '<span class="art-go">›</span>' +
    '</button>'
  )
  if (kindOf(f) !== 'code') return preview
  // Element Plus VideoPlay SVG，沿用已安装的开源图标。
  return '<div class="art-entry" data-art-key="' + esc(key) + '">' + preview +
    '<button type="button" class="art-sandbox" data-art-sandbox="1" data-path="' + esc(f.path) +
    '" data-label="' + esc(label || f.name) + '" aria-label="' + esc('在沙箱中打开 ' + (label || f.name)) + '">' +
    '<svg viewBox="0 0 1024 1024" aria-hidden="true"><path fill="currentColor" d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896m0 832a384 384 0 0 0 0-768 384 384 0 0 0 0 768m-48-247.616L668.608 512 464 375.616zm10.624-342.656 249.472 166.336a48 48 0 0 1 0 79.872L474.624 718.272A48 48 0 0 1 400 678.336V345.6a48 48 0 0 1 74.624-39.936z"/></svg>' +
    '进入沙箱</button></div>'
}

export interface WallState {
  files: ArtifactFile[]
  /** 正在拉树 */
  loading: boolean
  /** 至少成功拉到过一次（决定了要不要报「N 项」） */
  loaded: boolean
  /** 失败原因（读不到清单时如实显示，不装作「没有产物」） */
  error: string
  /** 智能体正在生成中（用于空态区分生成中与已结束无产物） */
  generating?: boolean
  filter?: ArtifactFilter
  directoriesOnly?: boolean
}

/** 整张卡的 HTML（含头部与刷新按钮）—— 作为 `.art-card` 的 innerHTML */
export function wallHTML(s: WallState): string {
  /* 2026-10-20：上屏只列**主要产物**（过滤 + 中文短名都在 pickMainFiles 里） */
  const main = pickMainFiles(s.files)
  const history = pickMainFiles(s.files, true)
  const visible = s.filter === 'history' ? history : main.filter(file => matchesArtifactFilter(file, s.filter ?? 'all'))
  const filtered = s.files.length > main.length
  const count = s.loaded ? '<em class="art-count">' + main.length + ' 项</em>' : ''
  const head =
    '<div class="art-head"><span class="art-title">任务产物</span>' +
    count +
    '<button type="button" class="art-refresh" data-art-refresh="1"' + (s.loading ? ' disabled aria-busy="true"' : '') + '>' +
    (s.loading ? '读取中…' : '刷新') +
    '</button></div>'

  let body: string
  if (s.error) {
    body = '<div class="art-empty">产物清单没读到：' + esc(s.error) + '</div>'
  } else if (s.loading && !s.loaded) {
    body = '<div class="art-empty">正在读这个会话的产物…</div>'
  } else if (!visible.length) {
    body = '<div class="art-empty">' + (main.length ? '这一类暂时没有主要产物' :
      s.files.length ? '当前文件均为过程文件或尚未确认的主要产物' :
      s.directoriesOnly ? '后端只返回了空目录，未返回任何文件。请检查服务器的产物存放位置与子会话关联；这不代表文件已被删除。' :
      (!s.loaded || s.generating) ? '智能体正在分析与生成中，产物落盘后会自动显示（每 5 分钟自动刷新，也可点击右上角「刷新」）。' :
      '当前会话的产物接口未返回文件') + '</div>'
  } else {
    body = '<div class="art-grid">' + visible.map((f) => cardHTML(f, f.label, f.dlName, f.hint, f.revisionLabel, s.filter === 'history' ? f.path : undefined)).join('') + '</div>'
  }

  const note = main.length
    ? '<div class="art-note">默认展示主要产物的当前版本'
      + (filtered ? '，已折叠 ' + (s.files.length - main.length) + ' 个过程文件或旧版本' : '')
      + '。点一下就能看全文，每 5 分钟自动刷新。</div>'
    : ''

  const pending = s.files.some(file => file.analysisVisibility === 'unverified')
    ? '<div class="art-note">部分逐问分析台账待同步，已保留最新稿供查看，阶段状态尚未核实</div>' : ''
  const filters = '<div class="art-filters" role="group" aria-label="按产物类型筛选">' +
    (Object.keys(ARTIFACT_FILTERS) as ArtifactFilter[]).filter(key => key !== 'history' || history.length || s.filter === key).map(key => {
      const total = key === 'history' ? history.length : main.filter(file => matchesArtifactFilter(file, key)).length
      return '<button type="button" class="art-filter" data-art-filter="' + key + '" aria-pressed="' +
        ((s.filter || 'all') === key) + '">' + ARTIFACT_FILTERS[key] + '<span>' + total + '</span></button>'
    }).join('') + '</div>'
  return head + filters + note + pending + body
}

/* ── 样式（自己注入，不动生成物那套 CSS） ─────────────────────────────────── */

const STYLE_ID = 'smyy-artifact-style'

export function ensureArtifactStyle(): void {
  if (typeof document === 'undefined') return
  /* 光看 id 不够：活久了的文档里那张表可能是旧版本的（见 live/index.ts 同一处说明） */
  const prev = document.getElementById(STYLE_ID)
  if (prev) {
    if (prev.textContent === ARTIFACT_CSS) return
    prev.remove()
  }
  const el = document.createElement('style')
  el.id = STYLE_ID
  el.textContent = ARTIFACT_CSS
  document.head.appendChild(el)
}

const ARTIFACT_CSS = `
.art-card{display:block;position:relative;margin:10px 0 2px;padding:14px 16px;border:1px solid #d8e8e5;border-radius:16px;background:#fff;box-shadow:0 4px 16px -4px rgb(11 110 104 / 6%),0 1px 3px rgb(11 110 104 / 4%)}
.art-head{display:flex;align-items:center;gap:8px}
.art-filters{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0;animation:art-entry-in .18s ease both}
.art-filter{display:flex;gap:5px;align-items:center;padding:4px 11px;border:1px solid #d8e8e5;border-radius:999px;background:#f8fcfb;color:#3d6570;cursor:pointer;font:inherit;font-size:11.5px;font-weight:600;transition:background .18s,color .18s,border-color .18s,transform .18s}
.art-filter span{font-size:10px;opacity:.75}
.art-filter[aria-pressed=true]{background:#12a594;color:#fff;border-color:#12a594;box-shadow:0 3px 10px -2px rgb(18 165 148 / 32%)}
.art-filter:hover{background:#effaf8;border-color:#12a594;color:#0b6e68;transform:scale(1.025)}
.art-filter[aria-pressed=true]:hover{background:#0e8f84;color:#fff}
.art-filter:active{transform:scale(.97)}
.art-filter:focus-visible{outline:2px solid #0b6e68;outline-offset:2px}
.art-status{align-self:flex-start;font-size:10.5px;font-weight:700;line-height:18px;padding:0 8px;border-radius:999px;background:#e6f6f3;color:#0b6e68}
.art-item,.art-refresh{transition:background .18s,border-color .18s,transform .18s,opacity .18s}
.art-item:not(:disabled):hover,.art-refresh:not(:disabled):hover{transform:scale(1.015)}
.art-item:not(:disabled):active,.art-refresh:not(:disabled):active{transform:scale(.98)}
.art-item:disabled,.art-refresh:disabled{opacity:.6;cursor:wait}
.art-item:focus-visible,.art-refresh:focus-visible{outline:2px solid #0b6e68;outline-offset:2px}
.art-empty{animation:art-entry-in .18s ease both}
.art-title{font-size:13.5px;font-weight:700;color:#0b2e36}
.art-count{padding:0 7px;border-radius:999px;background:#eef6f5;color:#0b6e68;font-style:normal;font-size:11px;line-height:17px;font-weight:700}
.art-refresh{margin-left:auto;flex:0 0 auto;padding:3px 11px;border:1px solid #cde6e3;border-radius:999px;background:#f2fbfa;color:#0b6e68;font-size:12px;line-height:18px;cursor:pointer;transition:background .12s ease,color .12s ease,border-color .12s ease}
.art-refresh:hover{background:#12a594;border-color:#12a594;color:#fff}
.art-note{margin:5px 0 8px;color:#7c99a1;font-size:11.5px;line-height:1.6}
.art-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:8px}
.art-item{display:flex;align-items:center;gap:9px;width:100%;min-width:0;padding:9px 11px;border:1px solid #d8e8e5;border-radius:12px;background:#fafdfd;text-align:left;cursor:pointer;transition:background .12s ease,border-color .12s ease}
.art-item:hover{background:#effaf8;border-color:#12a594}
.art-ico{flex:0 0 auto;width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:8px;background:#9fb0b4;color:#fff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;font-weight:700;letter-spacing:-.2px}
.art-ico.doc{background:#12a594}
.art-ico.code{background:#146c87}
.art-ico.sheet{background:#2f9e6f}
.art-ico.img{background:#e0a04a}
.art-ico.pdf{background:#b0563f}
.art-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.art-meta b{font-size:12.5px;font-weight:600;color:#123039;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.art-meta em{font-style:normal;font-size:11px;color:#8fa5a9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.art-go{flex:0 0 auto;color:#bfd5d3;font-size:15px;line-height:1}
.art-item:hover .art-go{color:#0b6e68}
.art-entry{display:flex;flex-direction:column;gap:5px;min-width:0;animation:art-entry-in .18s ease both}
.art-sandbox{display:flex;align-items:center;justify-content:center;gap:5px;min-height:30px;padding:4px 12px;border:1px solid #b8d7e6;border-radius:999px;background:#edf6fa;color:#146c87;font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;transition:background .18s ease,border-color .18s ease,color .18s ease,transform .18s ease,opacity .18s ease;animation:art-entry-in .18s ease both}
.art-sandbox svg{width:14px;height:14px;flex-shrink:0}
.art-sandbox:hover{background:#12a594;border-color:#12a594;color:#fff;transform:translateY(-1px)}
.art-sandbox:active{transform:scale(.98)}
.art-sandbox:focus-visible{outline:2px solid #0b6e68;outline-offset:2px}
@keyframes art-entry-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
@media(prefers-reduced-motion:reduce){.art-filters,.art-filter,.art-item,.art-refresh,.art-empty,.art-entry,.art-sandbox{animation:none;transition:none}}
.art-empty{margin:6px 0 2px;padding:14px;border:1px dashed #d8e8e5;border-radius:12px;background:#fafdfd;color:#57727c;font-size:12.5px;line-height:1.7}
.art-pv{margin:0;padding:12px 14px;color:#123039;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.7;white-space:pre-wrap;word-break:break-word}
.art-pv-note{margin:10px 12px;padding:10px 12px;border:1px dashed #d8e8e5;border-radius:12px;background:#fafdfd;color:#57727c;font-size:12.5px;line-height:1.7}
.art-pv-img{display:block;max-width:100%;height:auto;margin:0 auto;border-radius:9px}
.art-pv-pdf{display:block;width:100%;height:75vh;border:0;background:#fff;animation:art-entry-in .2s ease both;transition:opacity .18s ease,transform .18s ease}
@media(prefers-reduced-motion:reduce){.art-pv-pdf{animation:none;transition:none}}
.art-document-view{container-type:inline-size;min-width:0;padding:12px;background:#f1f4f8;box-sizing:border-box;animation:art-entry-in .2s ease both}
.art-document{box-sizing:border-box;min-width:0;max-width:794px;margin:0 auto;padding:36px 40px 48px;background:#fff;border:1px solid #e2e8f0;box-shadow:0 2px 8px #0f172a08;color:#202733;font:14px/1.85 "Times New Roman","Noto Serif CJK SC","Source Han Serif SC",SimSun,serif;overflow-wrap:anywhere;text-align:left}
.art-document :where(h1,h2,h3,h4,h5,h6){font-family:Arial,"Microsoft YaHei",sans-serif;font-weight:700;line-height:1.5;color:#111827;overflow-wrap:anywhere;break-after:avoid}
.art-document h1{font-size:23px;margin:30px 0 18px}
.art-document>h1:first-child{margin:0 0 22px;text-align:center;line-height:1.55}
.art-document h2{font-size:19px;margin:28px 0 12px;padding-bottom:8px;border-bottom:1px solid #e2e8f0}
.art-document h3{font-size:16px;margin:22px 0 10px}
.art-document :where(h4,h5,h6){font-size:14px;margin:18px 0 8px}
.art-document p{margin:0 0 14px}
.art-document :where(ul,ol){margin:10px 0 16px;padding-left:1.8em}
.art-document li{margin:5px 0}
.art-document li>p{margin:0 0 6px}
.art-document blockquote{margin:16px 0;padding:10px 16px;border-left:3px solid #94a3b8;background:#f8fafc;color:#475569}
.art-document blockquote>:last-child{margin-bottom:0}
.art-document hr{margin:24px 0;border:0;border-top:1px solid #e2e8f0}
.art-document a{color:#2563eb;text-decoration:underline;text-underline-offset:3px;transition:color .16s ease}
.art-document a:hover{color:#1e40af}
.art-document :where(a,.art-document-table):focus-visible{outline:2px solid #2563eb;outline-offset:3px}
.art-document-table{max-width:100%;overflow-x:auto;margin:18px 0 22px;overscroll-behavior-x:contain;border-block:1.5px solid #64748b;scrollbar-width:thin}
.art-document table{width:100%;min-width:360px;border-collapse:collapse;font-size:12.5px;line-height:1.7;text-align:left}
.art-document :where(th,td){padding:9px 12px;vertical-align:top;border-bottom:1px solid #e2e8f0;min-width:4em}
.art-document th{font-family:Arial,"Microsoft YaHei",sans-serif;font-weight:600;white-space:nowrap;background:#f8fafc;color:#334155;border-bottom:1px solid #94a3b8}
.art-document td:first-child{white-space:nowrap}
.art-document tbody tr:last-child td{border-bottom:0}
.art-document :where(pre,code){font-family:Consolas,"Courier New",monospace;font-size:.9em}
.art-document code{padding:2px 4px;border-radius:3px;background:#f1f5f9;color:#334155}
.art-document pre{max-width:100%;overflow:auto;margin:16px 0;padding:14px 16px;border:1px solid #e2e8f0;border-radius:5px;background:#f8fafc;line-height:1.65;white-space:pre;overflow-wrap:normal}
.art-document pre code{padding:0;background:none;color:inherit}
.art-document .art-pv-img{margin:20px auto;border-radius:0}
.art-document .art-math{display:flex;align-items:center;gap:16px;max-width:100%;overflow-x:auto;margin:20px 0;padding:10px 0;color:#111827}
.art-document .art-math math{margin:auto;flex-shrink:0}
.art-document .art-equation-number{margin-left:auto;white-space:nowrap;font-size:12px}
.art-document .art-math-error{white-space:pre-wrap}
.art-document>:last-child{margin-bottom:0}
@container(max-width:440px){.art-document{padding:24px 20px 32px;font-size:13px}.art-document h1{font-size:21px}.art-document h2{font-size:17px}.art-document h3{font-size:15px}.art-document :where(th,td){padding:8px 10px}}
@container(max-width:300px){.art-document{padding:20px 14px 28px}.art-document h1{font-size:19px}}
@media(prefers-reduced-motion:reduce){.art-document-view{animation:none}.art-document a{transition:none}}
@media (max-width:560px){.art-grid{grid-template-columns:minmax(0,1fr)}}
`
