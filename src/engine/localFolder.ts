/**
 * 本机文件夹（File System Access API）—— 让沙箱产物直接落到用户自己的目录
 *
 * 为什么要这一层：
 *   沙箱跑在浏览器的 WebAssembly 里，Pyodide 只有虚拟工作区，产物只能待在内存里，
 *   想拿到本机就得手动点下载 —— 对「小白跑一次完整流程」来说这一步太劝退。
 *   浏览器其实给了受控的写盘能力：用户在弹窗里**亲自**选一个文件夹，
 *   脚本就获得该文件夹的读写权，可以在里面建子目录、写文件。
 *
 * 硬边界（不是实现取舍，是浏览器安全模型，别想着绕）：
 *   1. 拿不到完整路径字符串。用户选 D:\Desktop，我们只知道句柄叫 「Desktop」，
 *      拿不到盘符 —— 所以界面上一律用「Desktop / 案例名 / output」这种相对说法。
 *   2. 只有 Chromium 系（Chrome / Edge）支持；Firefox / Safari 走降级（只在沙箱里跑）。
 *   3. 首次必须由用户手势触发；刷新页面后句柄还在（IndexedDB 存得下），
 *      但权限可能要再确认一次，靠 requestPermission() 补。
 *   4. 只能访问用户点过的那棵树，不能越界读别的目录。
 */

const DB_NAME = 'smyy-local-folder'
const STORE = 'handles'
const ROOT_KEY = 'root'

/** 选中目标：根目录句柄 + 本题子目录名 */
export interface LocalTarget {
  root: FileSystemDirectoryHandle
  /** 本题子目录名（已按文件系统规则清洗） */
  caseName: string
}

/** 从本机目录读出来的一个文件 */
export interface LocalFile {
  /** 相对 data/ 或 output/ 的路径，用 / 分隔 */
  path: string
  bytes: Uint8Array
}

/** 浏览器是否支持选目录（Chromium 88+） */
export function supportsLocalFolder(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
}

/**
 * 让用户选一个文件夹。
 *
 * mode: 'readwrite' 是关键 —— 少了它只能读，产物写不回去。
 * 用户取消时浏览器抛 AbortError，调用方按「放弃」处理即可。
 */
export async function pickRootFolder(): Promise<FileSystemDirectoryHandle> {
  if (!window.showDirectoryPicker) throw new Error('当前浏览器不支持选择本机文件夹，请使用 Chrome 或 Edge')
  return window.showDirectoryPicker({ id: 'smyy-case-folder', mode: 'readwrite', startIn: 'desktop' })
}

/**
 * 确认/申请读写权限。
 *
 * 刷新页面后拿回来的句柄权限是 'prompt'，必须再申请一次；这个申请要在用户手势里调用，
 * 否则浏览器直接拒绝（所以只在「点运行」这条链路上调用）。
 */
export async function ensurePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const descriptor = { mode: 'readwrite' as const }
  const current = (await handle.queryPermission?.(descriptor)) ?? 'granted'
  if (current === 'granted') return true
  const next = (await handle.requestPermission?.(descriptor)) ?? 'denied'
  return next === 'granted'
}

/**
 * 把题目标题变成合法的目录名。
 *
 * Windows 不允许 \ / : * ? " < > |，也不吃结尾的点和空格；
 * 题面标题里常有全角空格（U+3000），一并折成半角。
 */
export function caseFolderName(title: string | undefined, fallback: string): string {
  const base = (title ?? '').replace(/\u3000/g, ' ').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()
  const cleaned = base.replace(/[. ]+$/, '').slice(0, 60)
  return cleaned || fallback
}

/* ── 目录读写 ─────────────────────────────────────────────────────── */

/** 取（或建）本题目录，连同 data/ 与 output/ 两个子目录 */
export async function openCaseTree(target: LocalTarget): Promise<{
  caseDir: FileSystemDirectoryHandle
  dataDir: FileSystemDirectoryHandle
  outputDir: FileSystemDirectoryHandle
}> {
  const caseDir = await target.root.getDirectoryHandle(target.caseName, { create: true })
  const dataDir = await caseDir.getDirectoryHandle('data', { create: true })
  const outputDir = await caseDir.getDirectoryHandle('output', { create: true })
  return { caseDir, dataDir, outputDir }
}

/** 递归列出目录下的文件（读出来就算，不保留句柄） */
export async function readTree(dir: FileSystemDirectoryHandle, prefix = '', depth = 0): Promise<LocalFile[]> {
  if (depth > 4) return []
  const files: LocalFile[] = []
  // values() 是实验特性，个别版本没有 —— 那种情况当空目录处理，不阻断运行
  if (!dir.values) return files
  for await (const entry of dir.values()) {
    if (entry.kind === 'file') {
      const file = await (entry as FileSystemFileHandle).getFile()
      // 单文件 20MB 是沙箱装载上限，与 FileEditorView 的口径保持一致
      if (file.size > 20 * 1024 * 1024) continue
      files.push({ path: prefix + entry.name, bytes: new Uint8Array(await file.arrayBuffer()) })
    } else {
      files.push(...(await readTree(entry as FileSystemDirectoryHandle, prefix + entry.name + '/', depth + 1)))
    }
  }
  return files
}

/** 列目录里的文件名（判定「本机已有数据」用，不读内容） */
export async function listNames(dir: FileSystemDirectoryHandle): Promise<string[]> {
  if (!dir.values) return []
  const names: string[] = []
  for await (const entry of dir.values()) names.push(entry.name)
  return names
}

/**
 * 写一个文件到目录，必要时逐级建子目录。
 * relPath 里的 '..' 一律拒掉 —— 不能靠产物路径跳出用户选中的那棵树。
 */
export async function writeFileTo(dir: FileSystemDirectoryHandle, relPath: string, bytes: Uint8Array): Promise<void> {
  const parts = relPath.split('/').filter(Boolean)
  if (!parts.length || parts.some(part => part === '..' || part === '.')) throw new Error(`不安全的写入路径 ${relPath}`)
  const fileName = parts.pop()!
  let cursor = dir
  for (const part of parts) cursor = await cursor.getDirectoryHandle(part, { create: true })
  const handle = await cursor.getFileHandle(fileName, { create: true })
  const writable = await handle.createWritable()
  try {
    await writable.write(bytes as unknown as BufferSource)
  } finally {
    await writable.close()
  }
}

/** 把一批文件写进目录，返回写成功的相对路径 */
export async function writeAll(
  dir: FileSystemDirectoryHandle,
  files: Array<{ path: string; bytes: Uint8Array }>,
): Promise<string[]> {
  const done: string[] = []
  for (const file of files) {
    await writeFileTo(dir, file.path, file.bytes)
    done.push(file.path)
  }
  return done
}

/* ── 记住上次选的文件夹（IndexedDB 能存句柄） ───────────────────────── */

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开本地存储'))
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const db = await openDb()
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const request = run(tx.objectStore(STORE))
      request.onsuccess = () => resolve(request.result ?? null)
      request.onerror = () => reject(request.error ?? new Error('本地存储读写失败'))
      tx.oncomplete = () => db.close()
    })
  } catch {
    // 隐私模式 / 存储被清：记不住就记不住，下次再选一遍，不影响本次运行
    return null
  }
}

export async function rememberRoot(handle: FileSystemDirectoryHandle): Promise<void> {
  await withStore('readwrite', store => store.put(handle, ROOT_KEY) as IDBRequest<IDBValidKey>)
}

/** 取上次选的文件夹。注意权限可能已过期，调用方要再过一次 ensurePermission */
export async function recallRoot(): Promise<FileSystemDirectoryHandle | null> {
  return withStore<FileSystemDirectoryHandle | undefined>('readonly', store => store.get(ROOT_KEY)).then(value => value ?? null)
}

export async function forgetRoot(): Promise<void> {
  await withStore('readwrite', store => store.delete(ROOT_KEY) as unknown as IDBRequest<undefined>)
}

/** 一次会话内共享的当前目标，避免弹窗与编辑器各存一份 */
let current: LocalTarget | null = null

export function setCurrentTarget(target: LocalTarget | null): void {
  current = target
}

export function getCurrentTarget(): LocalTarget | null {
  return current
}
