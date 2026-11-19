/* Pyodide runs outside the UI thread. Only trusted user/agent code should be run:
   a worker prevents UI blocking but is not an origin or network security boundary. */
let runtime
let globals
let outputBytes = 0
const MAX_OUTPUT = 1024 * 1024
function output(stream, text) {
  if (outputBytes >= MAX_OUTPUT) return
  const chunk = (text + '\n').slice(0, MAX_OUTPUT - outputBytes)
  outputBytes += chunk.length
  postMessage({ type: 'output', stream, text: chunk })
  if (outputBytes >= MAX_OUTPUT) postMessage({ type: 'output', stream: 'stderr', text: '\n输出已达到 1 MB 上限\n' })
}
/* 运行时就绪性预检：public/python 的体积文件不进仓库，没跑 python:prepare 时
   importScripts 只会抛一句 NetworkError，排查成本极高。这里先探一次，把原因说清楚。
   注意不能只看状态码 —— dev server / nginx 常把未知路径回退成 index.html 并返回 200，
   必须确认拿到的确实是脚本。 */
async function ensureRuntime(indexURL) {
  let status = 0
  let detail = ''
  try {
    const response = await fetch(indexURL + 'pyodide.js', { cache: 'no-store' })
    status = response.status
    const type = response.headers.get('content-type') || ''
    if (response.ok && /javascript|ecmascript/i.test(type)) return
    detail = response.ok ? '站点把该路径回退成了 ' + type : 'HTTP ' + status
  } catch {
    detail = '网络错误'
  }
  throw new Error(
    'Python 运行时未就绪：' + indexURL + 'pyodide.js 不可用（' + detail + '）。\n' +
    '本地开发请在项目根目录执行 pnpm python:prepare 后刷新页面（体积运行时文件不进仓库）；\n' +
    '线上部署请确认 public/python 下的运行时文件已随构建产物一起发布。'
  )
}
/* 额外运行库：pulp 兼容层 + pandas 读写 xlsx 需要的 openpyxl（含 et_xmlfile）。
   都是纯 Python 包，直接解包到 /pyshim 即可 import；缺失时静默跳过，不阻断正常跑代码。 */
let extrasReady = false
async function installExtras(indexURL) {
  if (extrasReady) return
  runtime.FS.mkdirTree('/pyshim')
  runtime.runPython("import sys\nif '/pyshim' not in sys.path: sys.path.insert(0, '/pyshim')")
  try {
    const response = await fetch(indexURL + 'pulp.py', { cache: 'no-store' })
    if (response.ok) {
      const source = await response.text()
      /* dev server 会把未知路径回退成 index.html —— 认一下确实是 Python 再写进去 */
      if (/^\s*#.*coding|optlang/.test(source.slice(0, 400))) runtime.FS.writeFile('/pyshim/pulp.py', source)
    }
  } catch { /* 兼容层可缺席 */ }
  for (const name of ['openpyxl-3.1.2-py2.py3-none-any.whl', 'et_xmlfile-1.1.0-py3-none-any.whl']) {
    try {
      const response = await fetch(indexURL + name)
      if (!response.ok) continue
      const bytes = new Uint8Array(await response.arrayBuffer())
      /* 同样是防 SPA fallback：wheel 是 zip，开头必须是 PK */
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) continue
      runtime.FS.writeFile('/pyshim/' + name, bytes)
      runtime.runPython("import zipfile\nzipfile.ZipFile('/pyshim/" + name + "').extractall('/pyshim')")
    } catch { /* 可选依赖 */ }
  }
  extrasReady = true
}
/* ------------------------------------------------------------------
   本机路径兼容层（2026-10-23）

   数模代码普遍写死本机绝对路径，例如
     file_path = r"E:\Desktop\竞赛题目\C题\附件\附件1.xlsx"
   但 Pyodide 跑在浏览器的 WebAssembly 里，只有一个虚拟文件系统 /workspace，
   既看不到 C 盘也看不到 D 盘，直接 open 必然 FileNotFoundError —— 这不是代码写错，
   是运行环境换了。案例数据已经被 appendCaseData 注入到 /workspace/data/ 下，
   所以这里在「文件系统边界」按文件名做一次解析：
     · 只认 basename，在整个 /workspace 里找同名文件；
     · 中文附件名额外兜底一次（附件1.xlsx -> 1.xlsx）；
     · 写路径（open(mode 含 w/a/x)、makedirs）落到 /workspace/output/ 并自动建目录；
     · 映射发生时打印一行提示，让用户知道路径被改写，而不是被悄悄改掉。
   ------------------------------------------------------------------ */
const LOCALPATH_SHIM = String.raw`import builtins, io, os, re, sys, glob as _glob

# 先抓住原生实现，再打补丁 —— 否则 resolve() 内部调 os.makedirs 会被自己拦回来，无限递归。
_raw_open = builtins.open
_raw_makedirs = os.makedirs
_raw_mkdir = os.mkdir
_raw_listdir = os.listdir
_raw_exists = os.path.exists
_raw_isfile = os.path.isfile
_raw_isdir = os.path.isdir
_raw_glob = _glob.glob

WORKSPACE = '/workspace'
_KEEP = (WORKSPACE, '/pyshim', '/lib', '/usr', '/tmp', '/home', '/dev', '/proc', '/etc')
_seen = set()

def _is_local(p):
    if not isinstance(p, str) or not p:
        return False
    # Emscripten 内部常用 //lib/python3.11/... 这种双斜杠路径，先折叠再判断
    norm = re.sub(r'/{2,}', '/', p.replace('\\', '/'))
    # 工作区内部（以及运行时自身目录）不参与解析 —— 否则 os.makedirs 调 os.mkdir 会被补丁互相套住
    if norm == WORKSPACE or norm.startswith(WORKSPACE + '/'):
        return False
    for keep in _KEEP:
        if norm == keep or norm.startswith(keep + '/'):
            return False
    if '\\' in p:
        return True
    if len(p) > 2 and p[1] == ':' and p[0].isalpha():
        return True
    if p.startswith('/'):
        return True
    return False

def _find(name, want_dir=False):
    for root, dirs, files in os.walk(WORKSPACE):
        if name in (dirs if want_dir else files):
            return root.replace('\\', '/') + '/' + name
    return None

_ALT = re.compile(r'^附件(\d+)(\.[A-Za-z0-9]+)$')

def _alts(name):
    m = _ALT.match(name)
    if m:
        yield m.group(1) + m.group(2)
        yield '附件' + m.group(1) + m.group(2)

def _data_files():
    try:
        names = sorted(f for f in _raw_listdir(WORKSPACE + '/data') if not f.startswith('.'))
    except OSError:
        return '（空）'
    return '、'.join(names[:30]) if names else '（空）'

def _note(src, dst, write=False):
    key = (src, dst)
    if key in _seen:
        return
    _seen.add(key)
    short = dst.replace(WORKSPACE + '/', '')
    if write:
        # 本机副本已撤掉：产物一律先落在沙箱，跑完由页面存到本站，下一步自动读回
        sys.stderr.write('[沙箱] 「%s」已写到沙箱 %s，跑完会自动存到本站，下一步能直接读回\n'
                         % (short.split('/')[-1], short))
    else:
        # 用代码里的原始文件名，读者才对得上自己写的那行路径
        sys.stderr.write('[沙箱] 「%s」本机路径 %s 在浏览器里不存在，已改读沙箱里的 %s\n'
                         % (src.replace('\\', '/').rstrip('/').split('/')[-1], src, short))

def _after(norm, marker):
    """取 .../marker/ 之后的部分：E:\\...\\output\\1\\a.xlsx -> 1/a.xlsx。

    保留层级是有意义的 —— 赛题代码常按 output/<问号>/<文件> 分隔产物，
    压平成 output/a.xlsx 会让本机目录和代码里的结构对不上。"""
    key = '/' + marker + '/'
    idx = norm.find(key)
    if idx < 0:
        return None
    rel = norm[idx + len(key):].strip('/')
    return rel or None

def resolve(p, write=False, quiet=False):
    if not _is_local(p):
        return p
    norm = re.sub(r'/{2,}', '/', p.replace('\\', '/'))
    base = norm.rstrip('/').split('/')[-1]
    if not base:
        return p
    rel = _after(norm, 'output')
    if write:
        target = WORKSPACE + '/output/' + (rel or base)
        _raw_makedirs(os.path.dirname(target), exist_ok=True)
        _note(p, target, True)
        return target
    if rel:
        # 读回自己上一轮写出的产物：先按原层级找，找不到再退回按文件名找
        candidate = WORKSPACE + '/output/' + rel
        if _raw_exists(candidate):
            _note(p, candidate)
            return candidate
    hit = _find(base)
    if hit is None and '.' not in base:
        hit = _find(base, want_dir=True)
    if hit is None:
        for alt in _alts(base):
            hit = _find(alt)
            if hit:
                break
    if hit:
        _note(p, hit)
        return hit
    target = WORKSPACE + '/output/' + (rel or base)
    if quiet:
        return target
    raise FileNotFoundError(
        '沙箱里找不到「%s」。\n'
        '代码里的本机路径 %s 在浏览器中不存在 —— Pyodide 只有虚拟工作区，读不到 C/D 盘。\n'
        'data/ 下现有文件：%s\n'
        '解决：① 把数据文件作为案例的「数据文件」上传，或用沙箱的数据面板下载到本地；'
        '② 代码里改成相对路径 data/%s。' % (base, p, _data_files(), base)
    )

def _open(file, mode='r', *args, **kwargs):
    if isinstance(file, (str, bytes)):
        name = file.decode('utf-8', 'replace') if isinstance(file, bytes) else file
        file = resolve(name, write=any(c in mode for c in 'wax+'))
    return _raw_open(file, mode, *args, **kwargs)

builtins.open = _open
io.open = _open

os.makedirs = lambda name, *a, **k: _raw_makedirs(resolve(name, write=True), *a, **k)
os.mkdir = lambda name, *a, **k: _raw_mkdir(resolve(name, write=True), *a, **k)
os.listdir = lambda path='.': _raw_listdir(resolve(path))
os.path.exists = lambda p: _raw_exists(resolve(p, quiet=True))
os.path.isfile = lambda p: _raw_isfile(resolve(p, quiet=True))
os.path.isdir = lambda p: _raw_isdir(resolve(p, quiet=True))

def _glob_glob(pathname, *args, **kwargs):
    if _is_local(pathname):
        norm = pathname.replace('\\', '/')
        head, _, tail = norm.rpartition('/')
        # 目录部分先解析，找不到就原样交给上层（返回空列表而不是抛错）
        directory = resolve(head) if head else WORKSPACE
        return _raw_glob(directory.rstrip('/') + '/' + tail, *args, **kwargs)
    return _raw_glob(pathname, *args, **kwargs)

_glob.glob = _glob_glob
`;
function installLocalPaths() {
  try {
    runtime.FS.writeFile('/pyshim/localpaths.py', LOCALPATH_SHIM)
    runtime.runPython("import sys\nif '/pyshim' not in sys.path: sys.path.insert(0, '/pyshim')\nimport localpaths")
  } catch (error) {
    /* 兼容层装不上不应该阻断运行，退化成原生行为 */
    output('stderr', '路径兼容层未启用：' + String(error) + '\n')
  }
}
/* pulp 是否可用 —— 用户代码 import pulp 时才预加载 optlang，避免拉慢每次启动 */
function hasPulpShim() {
  try { return runtime.FS.analyzePath('/pyshim/pulp.py').exists } catch { return false }
}
async function boot(indexURL) {
  if (!runtime) {
    postMessage({ type: 'status', text: '正在初始化 Python 3.11' })
    // 失败就抛出，外层 onmessage 的 catch 会统一输出到 stderr 并收尾
    await ensureRuntime(indexURL)
    importScripts(indexURL + 'pyodide.js')
    try {
      runtime = await loadPyodide({ indexURL, stdout: () => {}, stderr: () => {}, stdin: () => { throw new Error('交互式 input() 暂不支持，请在代码中设置输入参数') } })
    } catch (error) {
      // pyodide.js 在、但 wasm / stdlib / 科学包缺文件时走到这里
      throw new Error('Pyodide 初始化失败（运行时文件不完整）：' + String(error) + '\n请在项目根目录执行 pnpm python:prepare 后重试。')
    }
    runtime.setStdout({ batched: text => output('stdout', text) })
    runtime.setStderr({ batched: text => output('stderr', text) })
    const version = runtime.runPython('import sys; sys.version.split()[0]')
    if (!version.startsWith('3.11.')) throw new Error(`需要 Python 3.11，实际为 ${version}`)
    runtime.FS.mkdirTree('/workspace')
    runtime.FS.chdir('/workspace')
    runtime.runPython("import os; os.environ['MPLBACKEND'] = 'Agg'")
    globals = runtime.toPy({ '__name__': '__main__' })
    await installExtras(indexURL)
    installLocalPaths()
    postMessage({ type: 'ready', version })
  }
}
function safePath(path) {
  if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').some(part => part === '..' || part === '.') || path.includes('\0')) throw new Error(`不合法的工作区路径: ${path}`)
  return '/workspace/' + path
}
function listFiles(directory = '/workspace', files = []) {
  for (const name of runtime.FS.readdir(directory)) {
    if (name === '.' || name === '..' || name === '__pycache__' || /\.py[co]$/i.test(name)) continue
    const full = directory + '/' + name
    const info = runtime.FS.stat(full)
    if (runtime.FS.isDir(info.mode)) listFiles(full, files)
    else files.push(full)
  }
  return files
}
function clearWorkspace(directory = '/workspace') {
  for (const name of runtime.FS.readdir(directory)) {
    if (name === '.' || name === '..') continue
    const full = directory + '/' + name
    if (runtime.FS.isDir(runtime.FS.stat(full).mode)) { clearWorkspace(full); runtime.FS.rmdir(full) }
    else runtime.FS.unlink(full)
  }
}
/* 把「入口文件 + 它递归 import 到的本地模块」的源码拼起来，交给 loadPackagesFromImports 判依赖。
   只按文件名匹配兄弟模块够用：沙箱工作区是扁平的 data/ + 代码根目录。 */
function collectSources(files, entryPath) {
  const byName = new Map()
  for (const file of files) {
    if (!file.path.endsWith('.py') || typeof file.content !== 'string') continue
    const bare = file.path.split('/').pop().replace(/\.py$/i, '')
    if (!byName.has(bare)) byName.set(bare, file.content)
    byName.set(file.path, file.content)
  }
  const entry = byName.get(entryPath)
  if (entry == null) return ''
  const chunks = [entry]
  const seen = new Set([entryPath])
  const queue = [entry]
  while (queue.length) {
    const source = queue.shift()
    for (const match of source.matchAll(/^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import|import[ \t]+([\w.]+))/gm)) {
      const name = (match[1] ?? match[2] ?? '').split('.')[0]
      if (!name || seen.has(name)) continue
      const body = byName.get(name)
      if (body == null) continue
      seen.add(name)
      chunks.push(body)
      queue.push(body)
    }
  }
  return chunks.join('\n')
}
self.onmessage = async ({ data }) => {
  outputBytes = 0
  const started = performance.now()
  try {
    await boot(data.indexURL)
    if (data.type === 'init') { postMessage({ type: 'done', exitCode: 0, elapsedMs: 0, files: [] }); return }
    if (data.type === 'deleteOutputs') {
      const fs = runtime.FS
      for (const path of data.paths) {
        const full = safePath(path)
        const segments = path.split('/')
        if (segments[0].toLowerCase() === 'data' || segments.some(segment => !segment)) continue
        let current = '/workspace'
        const present = segments.every(segment => {
          current += '/' + segment
          const entry = fs.analyzePath(current, true)
          return entry.exists && !fs.isLink(entry.object.mode)
        })
        if (present && fs.isFile(fs.lstat(full).mode)) fs.unlink(full)
      }
      postMessage({ type: 'done', exitCode: 0, elapsedMs: 0, files: [] })
      return
    }
    const before = new Map()
    if (data.type === 'run') {
      runtime.FS.chdir('/')
      clearWorkspace()
      for (const file of data.files) {
        const path = safePath(file.path)
        runtime.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')))
        const bytes = typeof file.content === 'string' ? new TextEncoder().encode(file.content) : file.content
        runtime.FS.writeFile(path, bytes)
      }
      globals.destroy()
      globals = runtime.toPy({ '__name__': '__main__', '__file__': safePath(data.path) })
      const entry = safePath(data.path)
      const parent = entry.slice(0, entry.lastIndexOf('/'))
      runtime.FS.chdir(parent)
      /* 只设置后端与 sys.path；产物一律留在沙箱内，跑完由页面存到本站（本机副本已撤掉） */
      runtime.runPython(`import sys, os\nsys.dont_write_bytecode = True\nsys.path[:] = [p for p in sys.path if not p.startswith('/workspace')]\nsys.path[:0] = [${JSON.stringify(parent)}, '/workspace']\nos.environ['SMYY_WORKSPACE'] = '/workspace'\nos.environ['MPLBACKEND'] = 'Agg'\nfor name, module in list(sys.modules.items()):\n    if str(getattr(module, '__file__', '')).startswith('/workspace/'):\n        del sys.modules[name]`)
    }
    for (const path of listFiles()) before.set(path, runtime.FS.readFile(path))
    postMessage({ type: 'status', text: '正在准备代码依赖' })
    // Imports from sibling modules must also load bundled scientific packages.
    /* 只跟随入口文件真正 import 的本地模块（同名 .py 视为兄弟模块）。
       早先这里把工作区里所有 .py 的 import 拼在一起扫描 —— 结果是跑到第 1 步（只 import
       pandas/numpy）也会去加载 lightgbm/sklearn，既拖慢启动，又因 wheel 缺失刷一屏 “Failed to fetch”。 */
    const sources = data.type === 'run' ? collectSources(data.files, data.path) : data.code
    /* pulp 兼容层内部 import optlang —— loadPackagesFromImports 只认用户代码的 import，认不出这层关系 */
    if (hasPulpShim() && /(^|\n)\s*(?:import|from)\s+pulp\b/.test(sources)) {
      postMessage({ type: 'status', text: '正在准备线性规划求解器（GLPK）' })
      await runtime.loadPackage(['optlang', 'swiglpk'])
    }
    await runtime.loadPackagesFromImports(sources, { messageCallback: text => postMessage({ type: 'status', text }), errorCallback: text => output('stderr', text) })
    postMessage({ type: 'status', text: '正在执行' })
    let exitCode = 0
    try {
      const result = await runtime.runPythonAsync(data.type === 'run' ? `exec(compile(${JSON.stringify(data.code)}, ${JSON.stringify(safePath(data.path))}, 'exec'))` : data.code, { globals })
      if (data.type === 'repl' && result !== undefined) output('stdout', String(result))
      result?.destroy?.()
    } catch (error) {
      // sys.exit(0) is a successful script exit, while all other errors keep the traceback.
      const exit = String(error).match(/\nSystemExit(?:: ([^\n]*))?\s*$/)
      const value = exit?.[1]?.trim()
      if (exit && (!value || value === 'None' || value === '0')) exitCode = 0
      else { exitCode = exit && /^-?\d+$/.test(value || '') ? Number(value) : 1; output('stderr', String(error)) }
    }
    // Export figures even when scripts use plt.show() with the noninteractive backend.
    runtime.runPython(`import sys\nif 'matplotlib.pyplot' in sys.modules:\n    import matplotlib.pyplot as plt\n    for number in plt.get_fignums():\n        plt.figure(number).savefig('/workspace/figure_%s.png' % number, bbox_inches='tight')\n    plt.close('all')`)
    const generated = []
    let total = 0
    for (const path of listFiles()) {
      const bytes = runtime.FS.readFile(path)
      const old = before.get(path)
      if (old && old.length === bytes.length && old.every((value, i) => value === bytes[i])) continue
      total += bytes.length
      if (total > 20 * 1024 * 1024) { output('stderr', '生成文件超过 20 MB，部分文件未导出'); break }
      generated.push({ path: path.slice('/workspace/'.length), bytes })
    }
    postMessage({ type: 'done', exitCode, elapsedMs: Math.round(performance.now() - started), files: generated })
  } catch (error) {
    output('stderr', String(error))
    postMessage({ type: 'done', exitCode: 1, elapsedMs: Math.round(performance.now() - started), files: [] })
  }
}
