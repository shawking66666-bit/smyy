/**
 * 产物卡渲染层（Step3）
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
import { artifactFileName } from './file'

/** 一个要上屏的产物文件 */
export interface ArtifactFile {
  name: string
  /** 相对路径；点开预览时原样回传（见 sandbox/api/artifact.ts 的硬约束） */
  path: string
  size: number
  updatedAt: number
  analysisVisibility?: 'complete' | 'initial' | 'unverified'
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
  const walk = (list: ArtifactNode[]): void => {
    for (const n of list) {
      if (n.type === 'dir') {
        if (n.children?.length) walk(n.children)
        continue
      }
      out.push({ name: n.name, path: n.path, size: n.size ?? 0, updatedAt: n.updatedAt ?? 0 })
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
     ① **过滤**（`pickMainFiles`）：只留四类能直接交出去的东西 —— 全局/逐问分析稿、
        各问解题代码、各问动画、各问结果图表。契约文件（`truth/*`）、运行说明、
        依赖清单、上传的原题附件一律不列（它们不是产物，是过程件）。
     ② **改名**（`labelOf`）：按「哪一问 + 什么类型」拼中文短名，原文件名降级成
        悬停提示里的副标题 —— 智能体起的文件名（`q01_m01_a01/main.py`）对用户没有意义。
   ────────────────────────────────────────────────────────────────────────── */

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

/** 路径里的问题号（0 基）；认不出来返回 -1 */
function qIndexOf(path: string): number {
  const p = String(path).replace(/\\/g, '/').toLowerCase()
  const m = /(?:^|\/)q(\d{1,2})(?:[_\-\/]|$)/.exec(p)
  if (!m) return -1
  const n = Number(m[1])
  return Number.isFinite(n) && n > 0 ? n - 1 : -1
}

function qCn(qi: number): string {
  return qi >= 0 ? CN_NUM[qi] ?? String(qi + 1) : ''
}

/** 过程件 / 辅助件：不进「主要产物」 */
const NOISE_NAME = /^(requirements\.txt|expected_outputs\.json|analysis_result\.json|state\.json|selection\.json|candidate_models\.json|readme(\S*)?\.md|readme_run\.md|\.ds_store)$/i
/* `logs/` 是校验、探针、审计的日志（q01_validate.txt 之类）：扩展名是 .txt，
   但它是过程记录不是分析稿 —— 不收进来，否则「分析」一栏里混进一堆日志，
   名字还都塌成「全局分析 / 问题一分析」，跟真的分析稿分不出来。 */
const NOISE_DIR = /\/(truth|input|uploads|logs|__pycache__|selftest)\//i

function isNoise(f: ArtifactFile): boolean {
  if (f.analysisVisibility === 'initial') return true
  const p = String(f.path).replace(/\\/g, '/')
  if (NOISE_NAME.test(artifactFileName(f))) return true
  if (NOISE_DIR.test('/' + p.replace(/^\/+/, ''))) return true
  return false
}

/** 主要产物的类型（决定图标配色与排序） */
type MainKind = 'analysis' | 'paper' | 'paper-outline' | 'quality' | 'backfill' | 'paper-tables' | 'document' | 'code' | 'anim' | 'result' | 'other'

const QUALITY_LABELS: Record<string, string> = {
  'quality_contract.json': '代码质量台账',
  'qa_s3.json': '代码独立质检',
  'qa_return.json': '用户回传质检',
  'draft_spec.json': '框架完成标准',
  'supporting_files.json': '论文支撑与证据清单',
  'layout_review.json': '论文版式检查记录',
  'qa_paper_outline.json': '框架独立质检',
  'qa_paper.json': '论文独立质检',
  'qa_paper_format.json': '论文格式检查',
  'qa_paper_draft.json': '论文内容检查',
}

export interface MainFile extends ArtifactFile {
  /** 上屏用的中文短名（原文件名进 title） */
  label: string
  /** 下载落盘名（短名 + 原扩展名；短名撞车时带原文件名区分） */
  dlName: string
  /** 副行补充（短名撞车时才给原文件名，让两张同名卡在屏上也能分辨） */
  hint: string
  kind: MainKind
}

function kindOf(f: ArtifactFile): MainKind {
  const p = String(f.path).replace(/\\/g, '/').toLowerCase()
  const ext = extOf(artifactFileName(f))
  if (QUALITY_LABELS[artifactFileName(f).toLowerCase()]) return 'quality'
  const role = documentRoleOf(f)
  if (role) return role
  if (ext === 'docx' || ext === 'doc' || ext === 'pdf') return 'document'
  if (ext === 'md' || ext === 'rst' || ext === 'txt') return 'analysis'
  if (ext === 'py' || ext === 'ipynb' || ext === 'js' || ext === 'm' || ext === 'r') return 'code'
  if (ext === 'html' || ext === 'htm') return 'anim'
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
  const qi = qIndexOf(f.path) >= 0 ? qIndexOf(f.path) : qIndexOf(name)
  const cn = qCn(qi)
  if (kind === 'quality') return QUALITY_LABELS[name.toLowerCase()]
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
  if (kind === 'document') return (cn ? `问题${cn}` : '') + (extOf(name) === 'pdf' ? 'PDF 文档' : 'Word 文档')
  if (kind === 'code') return cn ? `问题${cn}代码` : '解题代码'
  if (kind === 'anim') return cn ? `问题${cn}动画` : '可视化演示'
  if (kind === 'result') return cn ? `问题${cn}结果` : '结果文件'
  return f.name
}

const KIND_RANK: Record<MainKind, number> = { analysis: 0, 'paper-outline': 1, paper: 2, quality: 3, backfill: 4, 'paper-tables': 5, document: 6, code: 7, anim: 8, result: 9, other: 10 }

/** 文件名里的版本号（`analysis_v1.1.md` → 1001）；没有版本号当 0（最旧） */
function versionOf(name: string): number {
  const m = /v(\d+)(?:[._](\d+))?/i.exec(name)
  if (!m) return 0
  return Number(m[1]) * 1000 + Number(m[2] ?? 0)
}

/** 去掉版本号的文件名主干 —— 同一份稿子的不同版本靠它归组（analysis_v1.0 / v1.1 → analysis） */
function stemOf(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[._-]?v\d+(?:[._]\d+)*$/i, '')
}

/**
 * 产物列表 → **主要产物**列表。
 *
 * 代码按问收成一条：一问常常十几个 `.py`，全列出来等于没过滤。收的口径是
 * 「主入口优先」（`main.py`），没有就取路径最短的那个 —— 与 `codeRun.ts`
 * 挑主入口的口径一致，两边不会各说各话。
 *
 * 兜底：一条都认不出来时（换了一套目录约定的新题）就把过滤放下、原样全列 ——
 * 宁可多列，也不能让「产物」面板空着骗人说没产物。
 */
export function pickMainFiles(files: ArtifactFile[]): MainFile[] {
  const keep: MainFile[] = []
  const codeByQ = new Map<string, MainFile>()

  for (const f of files) {
    if (!f || !f.name) continue
    if (isNoise(f)) continue
    const kind = kindOf(f)
    if (kind === 'other') continue
    const out: MainFile = { ...f, kind, label: labelOf(f), dlName: '', hint: '' }
    if (kind !== 'code') {
      keep.push(out)
      continue
    }
    const key = String(qIndexOf(f.path) >= 0 ? qIndexOf(f.path) : -1)
    const prev = codeByQ.get(key)
    if (!prev) {
      codeByQ.set(key, out)
      continue
    }
    /* main.py 优先；都没有就看谁路径短（多半是入口） */
    const isMain = /(^|\/)main\.(py|m|js|r)$/i.test(f.path)
    const prevMain = /(^|\/)main\.(py|m|js|r)$/i.test(prev.path)
    if (isMain && !prevMain) codeByQ.set(key, out)
    else if (isMain === prevMain && f.path.length < prev.path.length) codeByQ.set(key, out)
  }

  for (const v of codeByQ.values()) keep.push(v)

  if (!keep.length) {
    return files
      .filter((f) => f && f.name && !isNoise(f))
      .map((f) => ({ ...f, kind: 'other' as MainKind, label: f.name, dlName: artifactFileName(f), hint: '' }))
  }

  /* 同一问的同一份稿子常有 v1.0 / v1.1 两版（智能体每改一版就另写一个文件），
     只留最新那版 —— 旧版是过程稿，列出来只会让人以为「有两份分析」。
     按原始目录、主干和格式归组，子会话及同稿的不同格式不能互相覆盖。 */
  const latest = new Map<string, MainFile>()
  const noVer: MainFile[] = []
  for (const f of keep) {
    if (f.kind !== 'analysis' && f.kind !== 'paper-outline') {
      noVer.push(f)
      continue
    }
    const name = artifactFileName(f)
    const path = f.path.replace(/\\/g, '/')
    const question = f.kind === 'analysis' ? /([^/]+\/questions\/q\d+)(?:\/|$)/i.exec(path) : null
    const key = (question?.[1] ?? path.slice(0, path.lastIndexOf('/'))) + '|' + stemOf(name) + '|' + extOf(name)
    const prev = latest.get(key)
    if (!prev || versionOf(name) > versionOf(artifactFileName(prev)) ||
      versionOf(name) === versionOf(artifactFileName(prev)) && f.updatedAt > prev.updatedAt) latest.set(key, f)
  }
  const kept: MainFile[] = [...noVer, ...latest.values()]

  /* 同一类里按问题号排；不同类型按 分析 → 代码 → 动画 → 结果 */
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
    const tag = f.name.startsWith(name) ? f.name.slice(name.length) : ''
    const stem = name.replace(/\.[^.]+$/, '') + tag
    const same = (dup.get(f.label) ?? 0) > 1
    f.dlName = same ? `${f.label}-${stem}${ext}` : `${f.label}${ext}`
    f.hint = same ? stem : ''
  }
  return kept
}

/** 一张文件卡（`data-path` / `data-label` / `data-dl` 是给桥接层做事件委托用的，路径原样） */
export function cardHTML(f: ArtifactFile, label?: string, dlName?: string, hint?: string): string {
  const name = artifactFileName(f)
  const ic = iconOf(name)
  const sub = fmtSize(f.size) + (/\.(md|txt|rst)$/i.test(name) ? ' · 可下载 Word' : '') + (hint ? ' · ' + hint : '')
  const version = documentVersion(name), status = documentState(f)
  const preview = (
    '<button type="button" class="art-item" data-path="' + esc(f.path) + '" title="' + esc(f.path) + '"' +
    ' data-label="' + esc(label || f.name) + '" data-dl="' + esc(dlName || name) + '">' +
    '<span class="art-ico ' + ic.tone + '">' + esc(ic.text) + '</span>' +
    '<span class="art-meta"><b>' + esc(label || f.name) + '</b><em>' + esc([version ? 'v' + version : '', sub].filter(Boolean).join(' · ')) + '</em>' +
    (status ? '<span class="art-status">' + esc(status) + '</span>' : '') + '</span>' +
    '<span class="art-go">›</span>' +
    '</button>'
  )
  if (kindOf(f) !== 'code') return preview
  // Element Plus VideoPlay SVG，沿用已安装的开源图标。
  return '<div class="art-entry">' + preview +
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
}

/** 整张卡的 HTML（含头部与刷新按钮）—— 作为 `.art-card` 的 innerHTML */
export function wallHTML(s: WallState): string {
  /* 2026-10-20：上屏只列**主要产物**（过滤 + 中文短名都在 pickMainFiles 里） */
  const main = pickMainFiles(s.files)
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
  } else if (!main.length) {
    body =
      '<div class="art-empty">' + (s.files.some(file => file.analysisVisibility)
        ? '暂时没有可展示的主要产物，逐问分析尚未由台账确认完整。'
        : '这个会话还没有产物。智能体写出来的文件会出现在这里 —— ') +
      '它可能还在写（这类题常见要二三十分钟），过会儿点上方「刷新」再看。</div>'
  } else {
    body = '<div class="art-grid">' + main.map((f) => cardHTML(f, f.label, f.dlName, f.hint)).join('') + '</div>'
  }

  const note = main.length
    ? '<div class="art-note">分析 / 论文初稿框架 / 论文稿 / 质量记录 / 各问代码 · 动画 · 结果'
      + (filtered ? '，另有 ' + (s.files.length - main.length) + ' 个过程文件已折叠' : '')
      + '。点开预览，非文本文件可下载后查看。</div>'
    : ''
  const pending = s.files.some(file => file.analysisVisibility === 'unverified')
    ? '<div class="art-note">部分逐问分析台账待同步，已保留最新稿供查看，阶段状态尚未核实</div>' : ''

  const workflow = s.loaded && !s.error
    ? '<details class="art-workflow"><summary>新版解题流程与交付说明</summary>' +
      '<p>整题分析 → 逐问选模与分析 → 分析动画 → 全部小问代码与静态自检 → 用户运行与结果核验 → 论文初稿框架 → 标准化论文</p>' +
      '<p>代码自检只做口径审计与静态检查、不运行代码 自检文件不作为正式结果展示 论文数值须来自已核验的用户回传</p>' +
      '<p>框架包含章节与最低完成标准 标准稿补充正文与图表 文件已生成不代表独立质检或版式审核通过</p></details>'
    : ''
  return head + workflow + note + pending + body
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
.art-card{display:block;margin:10px 0 2px;padding:10px 12px;border:1px solid #dfeaea;border-radius:10px;background:#fff}
.art-head{display:flex;align-items:center;gap:8px}
.art-workflow{margin:8px 0;padding:8px 10px;border:1px solid #dbeafe;border-radius:8px;background:#f8fbff;color:#334155;font-size:12px;animation:art-entry-in .18s ease both}
.art-workflow summary{cursor:pointer;color:#1d4ed8;transition:color .18s ease,transform .18s ease}
.art-workflow summary:hover{color:#1e40af;transform:translateX(2px)}
.art-workflow summary:focus-visible{outline:2px solid #2563eb;outline-offset:3px}
.art-workflow p{line-height:1.8;margin:6px 0;animation:art-entry-in .18s ease both}
@supports(interpolate-size:allow-keywords){
  .art-workflow{interpolate-size:allow-keywords}
  .art-workflow::details-content{block-size:0;opacity:0;overflow:clip;transition:block-size .2s ease,opacity .2s ease,content-visibility .2s allow-discrete}
  .art-workflow[open]::details-content{block-size:auto;opacity:1}
}
.art-title{font-size:13.5px;font-weight:600;color:#0b2e36}
.art-count{padding:0 6px;border-radius:999px;background:#eef6f5;color:#0b6e68;font-style:normal;font-size:11px;line-height:16px}
.art-refresh{margin-left:auto;flex:0 0 auto;padding:2px 10px;border:1px solid #cde6e3;border-radius:999px;background:#f2fbfa;color:#0b6e68;font-size:12px;line-height:18px;cursor:pointer;transition:background .12s ease,color .12s ease,border-color .12s ease}
.art-refresh:hover{background:#12a594;border-color:#12a594;color:#fff}
.art-note{margin:5px 0 8px;color:#8fa5a9;font-size:11.5px;line-height:1.6}
.art-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:8px}
.art-item{display:flex;align-items:center;gap:9px;width:100%;min-width:0;padding:8px 9px;border:1px solid #e6f0ef;border-radius:9px;background:#fafdfd;text-align:left;cursor:pointer;transition:background .12s ease,border-color .12s ease}
.art-item:hover{background:#f0f8f7;border-color:#bfe3df}
.art-ico{flex:0 0 auto;width:26px;height:26px;display:flex;align-items:center;justify-content:center;border-radius:7px;background:#9fb0b4;color:#fff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;font-weight:700;letter-spacing:-.2px}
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
.art-status{align-self:flex-start;font-size:10px;line-height:17px;padding:0 6px;border-radius:5px;background:#eff6ff;color:#1d4ed8}
.art-item,.art-refresh,.art-dl{transition:background .18s ease,border-color .18s ease,transform .18s ease,opacity .18s ease}
.art-item:not(:disabled):hover,.art-refresh:not(:disabled):hover,.art-dl:not(:disabled):hover{transform:scale(1.015)}
.art-item:not(:disabled):active,.art-refresh:not(:disabled):active,.art-dl:not(:disabled):active{transform:scale(.98)}
.art-item:disabled,.art-refresh:disabled{opacity:.6;cursor:wait}
.art-item:focus-visible,.art-refresh:focus-visible,.art-dl:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.art-item,.art-empty,.art-document{animation:art-entry-in .18s ease both}
.art-document{padding:16px;color:#172b42;line-height:1.85;overflow-wrap:anywhere;font-size:14px;background:#fff}
.art-document h1,.art-document h2,.art-document h3{color:#0f172a;line-height:1.45;margin:1.3em 0 .6em}
.art-document h1{font-size:22px}.art-document h2{font-size:19px}.art-document h3{font-size:16px}
.art-document p{margin:.8em 0}.art-document li{margin:.3em 0}
.art-document table{display:block;overflow-x:auto;border-collapse:collapse;max-width:100%;margin:16px 0;font-size:12.5px}
.art-document th,.art-document td{border:1px solid #d9e2ed;padding:7px 10px;text-align:left;min-width:65px}
.art-document th{background:#eff6ff;color:#172b42}.art-document pre{overflow:auto;padding:12px;background:#f4f6fa;border-radius:8px;white-space:pre;line-height:1.6}
.art-document code{font-family:Consolas,monospace}.art-document blockquote{margin:12px 0;padding-left:12px;border-left:3px solid #b8c9df;color:#526174}
.art-math{display:flex;align-items:center;justify-content:center;gap:12px;overflow-x:auto;margin:18px 0;min-height:40px}
.art-document math{font-family:'Cambria Math',math}.art-equation-number{flex:none}.art-math-error{color:#b45309;white-space:pre-wrap}
.art-document .art-pv-img{max-height:65vh;object-fit:contain}
.art-entry{display:flex;flex-direction:column;gap:5px;min-width:0;animation:art-entry-in .18s ease both}
.art-sandbox{display:flex;align-items:center;justify-content:center;gap:5px;min-height:30px;padding:4px 9px;border:1px solid #dbeafe;border-radius:7px;background:#eff6ff;color:#1d4ed8;font:inherit;font-size:11.5px;cursor:pointer;transition:background .18s ease,border-color .18s ease,transform .18s ease,opacity .18s ease;animation:art-entry-in .18s ease both}
.art-sandbox svg{width:14px;height:14px;flex-shrink:0}
.art-sandbox:hover{background:#dbeafe;border-color:#93c5fd;transform:translateY(-1px)}
.art-sandbox:active{transform:scale(.98)}
.art-sandbox:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
@keyframes art-entry-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
@media(prefers-reduced-motion:reduce){.art-workflow,.art-workflow summary,.art-workflow p,.art-entry,.art-sandbox,.art-item,.art-empty,.art-document,.art-refresh,.art-dl{animation:none;transition:none}}
@media(prefers-reduced-motion:reduce){.art-workflow::details-content{transition:none}}
.art-empty{margin:6px 0 2px;padding:9px 11px;border:1px dashed #dfeaea;border-radius:9px;background:#fafdfd;color:#57727c;font-size:12.5px;line-height:1.7}
.art-pv{margin:0;padding:12px 14px;color:#123039;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.7;white-space:pre-wrap;word-break:break-word}
.art-pv-note{margin:10px 12px;padding:9px 11px;border:1px dashed #dfeaea;border-radius:9px;background:#fafdfd;color:#57727c;font-size:12.5px;line-height:1.7}
.art-pv-img{display:block;max-width:100%;height:auto;margin:0 auto;border-radius:9px}
@media (max-width:560px){.art-grid{grid-template-columns:minmax(0,1fr)}}
`
