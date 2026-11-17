/**
 * 沙箱产物 → 解题流程图（2026-10-28）
 *
 * 为什么要它：产物面板原本只有「文件树 + 纯文本预览」，
 * 一个多步案例跑完就是几十个文件平铺在那儿，读者看不出
 * 「这步读了什么、写了什么、跑的是哪段代码」。这里把产物树和代码正文
 * 放在一起做一次静态分析，还原出一条可以点开的流水线：
 *
 *   赛题数据 → 第 1 步（代码）→ 中间产物 → 第 2 步 → … → 最终产物
 *
 * 分析口径（全部是静态、保守的）：
 *   · 只认代码里**真正出现在读写调用旁边**的字符串字面量；
 *   · 支持 `X = "output/1/a.xlsx"` 这种先赋值后使用的写法（先收集变量表再解析）；
 *   · f-string（带 `{}`）一律跳过 —— 拼不出真实文件名，宁缺毋滥；
 *   · 步骤顺序按「谁写谁读」的依赖关系拓扑排序，同层按自然序稳定排列。
 *
 * 这个模块不碰网络、不碰 store，纯函数，方便单测（tests/artifact-flow.test.mjs）。
 */

import { pythonCalls, pythonPath } from './pythonPaths'
import { analyzePythonProject } from './pythonFileEffects'

/**
 * 文件在流程图里的三种身份。
 *
 * 早先只有 `exists` 一个布尔，于是「案例提交时上传的附件」和「上一步还没跑出来的产物」
 * 都显示成「未生成」—— 前者其实一直都在，只是它本来就不该出现在产物树里。
 */
export type FlowFileState =
  /** 工作区里真有，点开能预览 */
  | 'ready'
  /** 提交案例时就上传好的原始数据（题目附件 / 赛题数据），不是跑出来的 */
  | 'attachment'
  /** 某一步应该写出它，但还没跑 */
  | 'pending'

/** 一个产物文件 */
export interface FlowFile {
  /** 回传后端的原始路径 —— 点开预览时必须原样使用 */
  path: string
  /** 去掉后端根前缀后的路径，如 `output/2/result2.xlsx` */
  rel: string
  name: string
  size?: number
  /** 案例附件的下载地址（只有 attachment 且案例里配了 url 时才有） */
  url?: string
  state: FlowFileState
  /** 产物树里有没有实体。attachment 是外部输入，同样不在树里 */
  exists: boolean
}

/** 案例提交时上传的原始数据 */
export interface FlowDataset {
  name: string
  size?: number
  url?: string
}

/**
 * 读取路径的来路 —— 决定「工作区里没有」到底是「还没跑」还是「本来就在外面」。
 * `data/…` 是赛题给的原始数据，`output/…` 才是上一步的产物。
 */
export type FlowOrigin = 'data' | 'product' | 'unknown'

/** 一段解题代码 */
export interface FlowCode {
  path: string
  rel: string
  name: string
  text: string
  /** 案例管理里填的步骤标题，如「数据预处理」 */
  title?: string
  /** 案例管理里填的一句话说明 */
  note?: string
}

export interface FlowStep {
  key: string
  /** 从 1 开始的步骤序号（拓扑序） */
  index: number
  title: string
  note: string
  /** 这一步的产物主要落在哪个目录，用于归类展示 */
  outDir: string
  codes: FlowCode[]
  inputs: FlowFile[]
  outputs: FlowFile[]
  analysisNote?: string
}

export interface FlowGraph {
  /** 赛题数据：只读不写的那批 */
  datasets: FlowFile[]
  steps: FlowStep[]
  /** 写了但没人再读 —— 最终交付物 */
  finals: FlowFile[]
  /** 没有任何可分析代码时的兜底：按 output/ 目录分组 */
  byDir: boolean
}

/** 读 / 写 判定的关键词。顺序有意义：写优先。 */
const WRITE_CALL = /(savefig|to_excel|to_csv|to_pickle|ExcelWriter|np\.save|savemat|json\.dump|pickle\.dump|shutil\.copy|os\.makedirs)/
/**
 * 调用里的关键字实参（`result_file="output/3/result3.xlsx"`）算写出。
 *
 * ⚠️ 值必须以引号开头 —— 早先没这个约束，`result_file = os.path.join(...)`
 * 这种**变量赋值**也被当成写出，于是「读 result2.xlsx 的作图脚本」被算成了产出方。
 *
 * 允许行首：多行调用里关键字实参常常另起一行（`\n    result_file="output/4/x.xlsx"`），
 * 只认逗号/括号会漏掉整整一类写出。
 */
const WRITE_KWARG = /(?:^|[,(])\s*(result_file|output_file|out_file|save_path|target_file|dst)\s*=\s*(?:r)?["']/
const READ_CALL = /(read_excel|read_csv|read_json|read_pickle|ExcelFile|loadtxt|pickle\.load|json\.load|np\.load)/

/**
 * 路径当函数实参传出去的写法：`save_result(res_free, "output/1/result1_自由初始电量.xlsx")`。
 *
 * 这一行自己没有任何读写关键字 —— 真正的 `to_excel` 在被调函数体里，
 * 于是这两份结果既不进「输出」也不进「最终产物」，只有工作区里躺着（2026-10-28 补）。
 * 只看被调函数的名字猜意图：save/write/export/… 是写，load/read/… 是读。
 * 猜错的代价有限 —— 写错成读，最多少一个产物；读错成写，最多少一条依赖边。
 */
const WRITE_FN = /(?:^|[^\w.])(save|write|export|dump|persist|emit|store)[\w]*\s*\(/i
const READ_FN = /(?:^|[^\w.])(load|read|fetch|parse|import)[\w]*\s*\(/i

/** Resolve literal assignments and joined paths for later file operations. */
const PATH_ASSIGN = /^\s*([A-Za-z_]\w*)\s*=\s*(.+?)\s*$/
/** `def f(..., out_file=AUX_JSON_FILE)` —— 形参默认值把名字传下去，下面要追一层 */
const ALIAS = /(?:^|[(,])\s*([A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*)\s*(?=[,)])/gm
/** `fname = f"output/4/result4-2_{mode}.xlsx"` —— 变量名像产物名，就按产物模式收 */
const OUT_NAME = /(fname|fpath|out|output|result|save|dst|target|png|fig)/i
/** 任意单/双引号字面量 */
const LITERAL = /["']([^"'\n]{2,200})["']/g
/** f-string：`f"output/4/result4-2_{mode}.xlsx"` —— 拼不出完整名字，但能当模式匹配 */
const FSTRING = /f["']([^"'\n]{2,300})["']/g

/** 去掉后端根前缀（`artifacts` 可配，默认这个） */
export function stripRoot(path: string, root = 'artifacts'): string {
  const clean = String(path ?? '').replace(/\\/g, '/').replace(/^\.?\//, '')
  const prefix = root ? `${root.replace(/\/+$/, '')}/` : ''
  return prefix && clean.startsWith(prefix) ? clean.slice(prefix.length) : clean
}

function basename(path: string): string {
  const parts = String(path).split('/')
  return parts[parts.length - 1] || String(path)
}

function looksLikeFile(literal: string): boolean {
  /* 带花括号的是 f-string 片段，拼不出真实名字；纯目录（以 / 结尾）也不要 */
  if (!literal || literal.includes('{') || literal.includes('}')) return false
  if (literal.endsWith('/') || literal.endsWith('\\')) return false
  const ext = basename(literal).slice(basename(literal).lastIndexOf('.') + 1)
  /* 纯数字「扩展名」是目录带版本号的写法（`output/4.3`），别当文件 */
  if (!ext || /^\d+$/.test(ext)) return false
  return /\.[A-Za-z0-9]{1,8}$/.test(basename(literal))
}

/** 一行里出现的东西算读还是算写；两者都不是就返回 null */
function classifyLine(line: string): 'read' | 'write' | null {
  if (WRITE_CALL.test(line) || WRITE_KWARG.test(line) || WRITE_FN.test(line)) return 'write'
  if (READ_CALL.test(line) || READ_FN.test(line)) return 'read'
  return null
}

/**
 * 这个路径来自哪一类目录。
 *
 * 只看目录，不看文件名 —— 名字是作者起的，`附件1.xlsx` 和 `中间结果.xlsx` 从名字上分不出来，
 * 但 `data/` 和 `output/` 的语义在沙箱里是硬约定（见 README_沙箱路径改造）。
 */
function originOf(literal: string): FlowOrigin {
  const clean = String(literal ?? '').replace(/\\/g, '/').replace(/^\.\//, '')
  if (/^data\//i.test(clean) || /\/data\//i.test(clean)) return 'data'
  if (/^(output|results?)\//i.test(clean) || /\/(output|results?)\//i.test(clean)) return 'product'
  return 'unknown'
}

export interface FlowAnalysis {
  /** 这段代码写了哪些文件名（basename） */
  writes: Set<string>
  /** 这段代码读了哪些文件名（basename） */
  reads: Set<string>
  /** f-string 拼出来的产物名：按「前缀 + 后缀」去匹配真实文件 */
  writePatterns: Array<[string, string]>
  /** 每个读到的文件名来自 `data/` 还是 `output/` */
  readOrigins: Map<string, FlowOrigin>
  readPaths: Map<string, string>
  writePaths: Map<string, string>
  unresolvedPaths: number
  analysisLimited: boolean
}

/**
 * 静态分析一段代码读了什么、写了什么。
 *
 * 只按 basename 比较 —— 同一个工作区里同名文件几乎不存在，
 * 而写全路径匹配会被 `os.path.join(BASE, "x.xlsx")` 这类写法打散。
 */
export function analyzeCode(text: string, syntaxEffects = analyzePythonProject([{ path: '__flow__.py', text }]).get('__flow__.py')): FlowAnalysis {
  const writes = new Set<string>()
  const reads = new Set<string>()
  const writePatterns: Array<[string, string]> = []
  const readOrigins = new Map<string, FlowOrigin>()
  const readPaths = new Map<string, string>()
  const writePaths = new Map<string, string>()
  const vars = new Map<string, string>()

  /* 记一笔，顺便记住「读的这条路是什么来路」—— 后面区分附件与未生成全靠它 */
  const mark = (name: string, literal: string, role: 'read' | 'write'): void => {
    if (role === 'write') {
      writePaths.set(name, literal)
      writes.add(name)
      return
    }
    readPaths.set(name, literal)
    reads.add(name)
    if (!readOrigins.has(name)) readOrigins.set(name, originOf(literal))
  }

  const lines = String(text ?? '').split(/\r?\n/)
  /* 先建变量表：`file1 = "output/1/附件1_预处理后.xlsx"` / `BASE = os.path.join(X, "y")` */
  for (const line of lines) {
    const hit = PATH_ASSIGN.exec(line)
    if (hit) {
      const value = pythonPath(hit[2], vars)
      if (value !== undefined) vars.set(hit[1], value)
    }
  }
  /* 形参默认值转一手：`def f(..., out_file=AUX_JSON_FILE)` 之后 `open(out_file, "w")` 才认得出 */
  const aliases: Array<[string, string]> = []
  const whole = lines.join('\n')
  ALIAS.lastIndex = 0
  let alias: RegExpExecArray | null
  while ((alias = ALIAS.exec(whole))) aliases.push([alias[1], alias[2]])
  for (let round = 0; round < 3; round += 1) {
    let grew = false
    for (const [name, source] of aliases) {
      if (vars.has(name)) continue
      const value = vars.get(source)
      if (value === undefined) continue
      vars.set(name, value)
      grew = true
    }
    if (!grew) break
  }

  for (const args of pythonCalls(whole, 'open')) {
    const fileArg = args.find(arg => /^file\s*=/.test(arg))?.replace(/^file\s*=\s*/, '') ?? args[0]
    if (!fileArg) continue
    const modeArg = args.find(arg => /^mode\s*=/.test(arg))?.replace(/^mode\s*=\s*/, '')
      ?? (args[1] && !/^\w+\s*=/.test(args[1]) ? args[1] : undefined)
    const mode = modeArg === undefined ? 'r' : pythonPath(modeArg, vars)
    if (!mode || !/^[rwax][bt+]*$/.test(mode)) continue
    const path = pythonPath(fileArg, vars)
    if (path && looksLikeFile(path)) mark(basename(path), path, /[wax+]/.test(mode) ? 'write' : 'read')
  }

  for (const line of lines) {
    const role = classifyLine(line)
    /* f-string：写出了什么、或者赋给了一个像产物名的变量，就按「前缀 + 后缀」当模式收。
       例：逐日图 `图2_{d}_储能充放电.png`、四种策略 `result4-2_{mode}.xlsx`。
       ⚠️ 这段必须在 `role` 判空之前 —— `fname = f"..."` 这一行本身没有任何读写关键字。 */
    const assignTarget = /^\s*([A-Za-z_]\w*)\s*=\s*f["']/.exec(line)
    const patternWorthy = role === 'write' || (assignTarget ? OUT_NAME.test(assignTarget[1]) : false)
    if (patternWorthy) {
      FSTRING.lastIndex = 0
      let f: RegExpExecArray | null
      while ((f = FSTRING.exec(line))) {
        const raw = f[1]
        const open = raw.indexOf('{')
        const close = raw.lastIndexOf('}')
        if (open < 0 || close < open) continue
        const prefix = basename(raw.slice(0, open).replace(/^.*\//, ''))
        const suffix = raw.slice(close + 1)
        if (prefix || suffix) writePatterns.push([prefix, suffix])
      }
    }

    if (!role) continue
    /* 变量参数：`pd.read_excel(file1, ...)` / `result_file=fname` */
    for (const [name, value] of vars) {
      if (!new RegExp(`\\b${name}\\b`).test(line)) continue
      if (looksLikeFile(value)) mark(basename(value), value, role)
    }
    LITERAL.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = LITERAL.exec(line))) {
      if (looksLikeFile(m[1])) mark(basename(m[1]), m[1], role)
    }
  }

  // Syntax analysis resolves local and imported function calls; the existing scan retains legacy patterns.
  for (const path of syntaxEffects?.reads ?? []) mark(basename(path), path, 'read')
  for (const path of syntaxEffects?.writes ?? []) mark(basename(path), path, 'write')

  /* 同一段代码既读又写同名文件（覆盖式更新）时，以「写」为准，避免自环 */
  for (const name of writes) {
    // Generated sample data can still be the input of the same script.
    if (readOrigins.get(name) === 'data') continue
    reads.delete(name)
    readOrigins.delete(name)
  }
  return { writes, reads, writePatterns, readOrigins, readPaths, writePaths, unresolvedPaths: syntaxEffects?.unresolved.size ?? 0, analysisLimited: syntaxEffects?.limited ?? false }
}

/** 自然序：`output/2` 排在 `output/10` 前面，`4` 排在 `4.3` 前面 */
export function naturalCompare(a: string, b: string): number {
  const split = (s: string) => s.split(/(\d+(?:\.\d+)?)/).filter((x) => x !== '')
  const left = split(a)
  const right = split(b)
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const x = left[i]
    const y = right[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = Number(x)
    const ny = Number(y)
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
      if (nx !== ny) return nx - ny
    } else if (x !== y) {
      return x < y ? -1 : 1
    }
  }
  return 0
}

/** 这一步的产物落在哪个目录（`output/2/a.xlsx` → `output/2`） */
function outDirOf(files: FlowFile[]): string {
  for (const file of files) {
    const m = /^((?:output|results?)\/[^/]+)\//.exec(file.rel)
    if (m) return m[1]
  }
  return ''
}

/**
 * 组装流程图。
 *
 * @param files 工作区里的全部文件（含 data/ 与 output/），`path` 用后端原始路径
 * @param codes 代码文件（正文已取到）
 * @param root  后端产物根前缀，默认 `artifacts`
 * @param order 案例管理里配的代码顺序（按文件名），用于同层稳定排序
 * @param datasets 案例提交时上传的原始数据。产物树里永远不会有它们，
 *                 不显式传进来就只能显示成「未生成」
 */
export function buildFlow(
  files: ReadonlyArray<{ path: string; name?: string; size?: number }>,
  codes: ReadonlyArray<{ path: string; name?: string; text: string; title?: string; note?: string }>,
  root = 'artifacts',
  order: ReadonlyArray<string> = [],
  datasets: ReadonlyArray<FlowDataset> = [],
): FlowGraph {
  const known: FlowFile[] = files.map((f) => {
    const rel = stripRoot(f.path, root)
    return { path: f.path, rel, name: f.name || basename(rel), size: f.size, state: 'ready', exists: true }
  })
  /* 附件并进已知文件：它们一直都在，只是从来不会被「跑」出来 */
  for (const item of datasets) {
    const name = String(item?.name ?? '').trim().replace(/^.*[\\/]/, '')
    if (!name || known.some((f) => f.name === name)) continue
    known.push({
      path: `data/${name}`,
      rel: `data/${name}`,
      name,
      size: item.size,
      url: item.url,
      state: 'attachment',
      exists: false,
    })
  }
  const byName = new Map<string, FlowFile>()
  /* 同名时产物优先 —— 案例附件里常带一份「参考结果」（result2.xlsx 之类），
     它和代码写出的产物同名，不能让附件顶替掉真正的产物位置 */
  for (const file of known) {
    const hit = byName.get(file.name)
    if (!hit || (hit.state !== 'ready' && file.state === 'ready')) byName.set(file.name, file)
  }

  const orderIndex = new Map<string, number>()
  order.forEach((name, i) => orderIndex.set(name, i))

  const prepared: FlowCode[] = codes.map((c) => {
    const rel = stripRoot(c.path, root)
    return { path: c.path, rel, name: c.name || basename(rel), text: c.text, title: c.title, note: c.note }
  })

  const syntaxEffects = analyzePythonProject(prepared)
  const analyses = new Map<string, FlowAnalysis>()
  for (const code of prepared) analyses.set(code.path, analyzeCode(code.text, syntaxEffects.get(code.path)))

  /**
   * 没有实体时的占位。
   *
   * 附件只在「本来就该来自外部」的位置出现：
   *   · 写：永远不算附件 —— 案例附件里那份 `result2.xlsx` 是参考结果，
   *     代码要写的那个仍然是产物，不能因为同名就显示成「已有附件」；
   *   · 读：只有路径来自 `data/`（或没有目录信息）时才认附件。
   *     读 `output/2/result2.xlsx` 是在等上一步的产物，跟附件同名也不能算附件。
   */
  const stubOf = (name: string, role: 'read' | 'write', origin?: FlowOrigin, inferredPath = name): FlowFile => {
    const hit = byName.get(name)
    if (hit) {
      const attachment = hit.state === 'attachment'
      if (role === 'write' && attachment) return { path: name, rel: name, name, state: 'pending', exists: false }
      if (role === 'read' && attachment && origin === 'product') {
        return { path: name, rel: name, name, state: 'pending', exists: false }
      }
      return hit
    }
    return { path: inferredPath, rel: stripRoot(inferredPath, root), name, state: 'pending', exists: false }
  }

  /** 把一段代码的读/写解析成真实文件（writes 里的 f-string 模式在这里落地） */
  const resolved = new Map<string, { outputs: FlowFile[]; inputs: FlowFile[] }>()
  for (const code of prepared) {
    const a = analyses.get(code.path)!
    const outputs = new Map<string, FlowFile>()
    const inputs = new Map<string, FlowFile>()
    for (const name of a.writes) {
      const file = stubOf(name, 'write', undefined, a.writePaths.get(name))
      outputs.set(file.path, file)
    }
    /* `图2_{d}_储能充放电.png` 这类逐日产物：按前缀 + 后缀回捞工作区里真实存在的文件。
       附件不是任何一步的产物，所以只从 ready 里捞。 */
    for (const [prefix, suffix] of a.writePatterns) {
      for (const file of known) {
        if (file.state !== 'ready') continue
        if (file.name.length <= prefix.length + suffix.length) continue
        if (!file.name.startsWith(prefix) || !file.name.endsWith(suffix)) continue
        outputs.set(file.path, file)
      }
    }
    for (const name of a.reads) {
      const file = stubOf(name, 'read', a.readOrigins.get(name), a.readPaths.get(name))
      inputs.set(file.path, file)
    }
    resolved.set(code.path, { outputs: [...outputs.values()], inputs: [...inputs.values()] })
  }

  const writtenBy = new Map<string, Set<string>>()
  for (const code of prepared) {
    for (const file of resolved.get(code.path)!.outputs) {
      if (!writtenBy.has(file.name)) writtenBy.set(file.name, new Set())
      writtenBy.get(file.name)!.add(code.path)
    }
  }

  /* 读到的文件名来自哪类目录：`data/…` 是原始数据，`output/…` 是上一步的产物 */
  const readOrigins = new Map<string, FlowOrigin>()
  for (const a of analyses.values()) {
    for (const [name, origin] of a.readOrigins) if (!readOrigins.has(name)) readOrigins.set(name, origin)
  }

  /* 「工作区里没有」有两种完全不同的含义，不能都叫「未生成」：
       · 读的是 `data/…` —— 提交案例时就上传好的原始数据，本来就不该出现在产物树里 → 附件
       · 读的是 `output/…` 却没有任何一步写它 —— 确实还没跑出来 → 保持未生成
       · 裸文件名 —— 占位阶段已按附件清单认过一轮，认不出就保守当成还没生成 */
  for (const code of prepared) {
    const entry = resolved.get(code.path)!
    entry.inputs = entry.inputs.map((file) => {
      if (file.state !== 'pending' || writtenBy.has(file.name)) return file
      return readOrigins.get(file.name) === 'data' ? { ...file, state: 'attachment' as const } : file
    })
  }

  /* 依赖边：A 写了 f，B 读了 f → A 必须排在 B 前面 */
  const edges = new Map<string, Set<string>>()
  const indegree = new Map<string, number>()
  for (const code of prepared) {
    edges.set(code.path, new Set())
    indegree.set(code.path, 0)
  }
  for (const reader of prepared) {
    for (const file of resolved.get(reader.path)!.inputs) {
      for (const producer of writtenBy.get(file.name) ?? []) {
        if (producer === reader.path) continue
        const out = edges.get(producer)!
        if (out.has(reader.path)) continue
        out.add(reader.path)
        indegree.set(reader.path, (indegree.get(reader.path) ?? 0) + 1)
      }
    }
  }

  const sortKey = (code: FlowCode): [number, number, string] => {
    const idx = orderIndex.get(code.name)
    return [idx === undefined ? Number.MAX_SAFE_INTEGER : idx, 0, code.rel]
  }

  /* 拓扑排序；同层按案例配置的 order、再按自然序，保证每次渲染顺序一致 */
  const ready = prepared.filter((c) => (indegree.get(c.path) ?? 0) === 0)
  const sorted: FlowCode[] = []
  const done = new Set<string>()
  while (ready.length) {
    ready.sort((x, y) => {
      const [ax, , ax2] = sortKey(x)
      const [ay, , ay2] = sortKey(y)
      if (ax !== ay) return ax - ay
      return naturalCompare(ax2, ay2)
    })
    const code = ready.shift()!
    if (done.has(code.path)) continue
    done.add(code.path)
    sorted.push(code)
    for (const next of edges.get(code.path) ?? []) {
      indegree.set(next, (indegree.get(next) ?? 0) - 1)
      if ((indegree.get(next) ?? 0) === 0) {
        const node = prepared.find((c) => c.path === next)
        if (node) ready.push(node)
      }
    }
  }
  /* 有环 / 漏排的尾巴接在后面，宁多勿丢 */
  for (const code of prepared) if (!done.has(code.path)) sorted.push(code)

  const steps: FlowStep[] = sorted.map((code, i) => {
    const { outputs, inputs } = resolved.get(code.path)!
    const title = (code.title || '').trim() || code.name.replace(/\.py$/i, '')
    return {
      key: code.path,
      index: i + 1,
      title,
      note: (code.note || '').trim(),
      analysisNote: analyses.get(code.path)!.analysisLimited ? '静态分析达到复杂度上限，部分路径未展开'
        : analyses.get(code.path)!.unresolvedPaths ? '部分路径由运行时数据决定，以下仅列出可推断的路径' : undefined,
      outDir: outDirOf(outputs),
      codes: [code],
      inputs: [...inputs].sort((x, y) => naturalCompare(x.name, y.name)),
      outputs: [...outputs].sort((x, y) => naturalCompare(x.name, y.name)),
    }
  })

  const datasetList: FlowFile[] = []
  const finals: FlowFile[] = []
  /* 代码文件不是成果：即便某段代码写了一份 .py（复制脚本之类），也别进「最终产物」 */
  const CODE_FILE = /\.(py|ipynb|mjs|cjs|jsx?|tsx?|sh|bat|r)$/i
  const mentioned = (name: string): boolean =>
    steps.some((s) => s.inputs.some((f) => f.name === name) || s.outputs.some((f) => f.name === name))
  for (const file of known) {
    const isData = /^data\//.test(file.rel) || readOrigins.get(file.name) === 'data'
    const isWritten = writtenBy.has(file.name)
    if (isData) { datasetList.push(file); continue }
    if (isWritten && !CODE_FILE.test(file.name) && !steps.some((s) => s.inputs.some((f) => f.name === file.name))) {
      finals.push(file)
      continue
    }
    /* 工作区里真有、但代码里没解析出对应的读写（路径是从配置/函数参数拼出来的）：
       宁可挂在「最终产物」下也别让它凭空消失 —— 用户在本站产物里看得见它，
       流程图里却没有，最容易被当成「没生成」（2026-10-28）。 */
    if (!isWritten && file.state === 'ready' && !CODE_FILE.test(file.name) && !mentioned(file.name)) {
      finals.push(file)
    }
  }
  /* 代码里读、但案例附件清单没配上的原始数据，也要在「数据」区露头 ——
     否则它只在步骤输入里孤零零挂着一个「附件」，看不出全局缺了什么 */
  for (const step of steps) {
    for (const file of step.inputs) {
      if (file.state !== 'attachment') continue
      if (!datasetList.some((f) => f.name === file.name)) datasetList.push(file)
    }
  }

  /* 没有代码可分析（例如只跑了脚本、代码没进工作区）：退化成按 output/ 目录分组 */
  if (!steps.length) {
    const groups = new Map<string, FlowFile[]>()
    for (const file of known) {
      const m = /^((?:output|results?)\/[^/]+)\//.exec(file.rel)
      if (!m) continue
      if (!groups.has(m[1])) groups.set(m[1], [])
      groups.get(m[1])!.push(file)
    }
    const keys = [...groups.keys()].sort(naturalCompare)
    return {
      datasets: datasetList.sort((x, y) => naturalCompare(x.name, y.name)),
      byDir: true,
      finals: finals.sort((x, y) => naturalCompare(x.name, y.name)),
      steps: keys.map((key, i) => ({
        key,
        index: i + 1,
        title: key,
        note: '',
        outDir: key,
        codes: [],
        inputs: [],
        outputs: groups.get(key)!.sort((x, y) => naturalCompare(x.name, y.name)),
      })),
    }
  }

  return {
    datasets: datasetList.sort((x, y) => naturalCompare(x.name, y.name)),
    steps,
    finals: finals.sort((x, y) => naturalCompare(x.name, y.name)),
    byDir: false,
  }
}
