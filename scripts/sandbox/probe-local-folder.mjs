/**
 * 本机文件夹写盘逻辑的离线验证（2026-10-23）
 *
 * 为什么这么测：真正的 showDirectoryPicker 是浏览器原生弹窗，无头环境点不了，
 * 所以这里用内存版 FileSystemDirectoryHandle 假句柄，验证「建目录 / 写文件 / 读回来」
 * 这三段真实逻辑 —— 弹窗只负责拿到句柄，拿到之后的行为才是容易写错的地方。
 *
 * 跑法：node scripts/sandbox/probe-local-folder.mjs（会先用 esbuild 打一份 esm）
 */
import { build } from 'esbuild'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const outFile = path.join(root, '.tmpaudit/localFolder.mjs')
await mkdir(path.dirname(outFile), { recursive: true })
await build({
  entryPoints: [path.join(root, 'src/engine/localFolder.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  platform: 'neutral',
  outfile: outFile,
  logLevel: 'silent',
})
const mod = await import(pathToFileURL(outFile).href + '?t=' + Date.now())

/* ── 内存版句柄：只实现被测代码用到的那几个方法 ───────────────────── */
class FakeFile {
  constructor(name) { this.kind = 'file'; this.name = name; this.data = new Uint8Array() }
  async getFile() { return { name: this.name, size: this.data.length, arrayBuffer: async () => this.data.buffer } }
  async createWritable() {
    const self = this
    return { write: async chunk => { self.data = new Uint8Array(chunk) }, close: async () => {} }
  }
}
class FakeDir {
  constructor(name) { this.kind = 'directory'; this.name = name; this.map = new Map() }
  async getDirectoryHandle(name, options = {}) {
    const entry = this.map.get(name)
    if (entry) return entry
    if (!options.create) throw new DOMException('not found', 'NotFoundError')
    const dir = new FakeDir(name)
    this.map.set(name, dir)
    return dir
  }
  async getFileHandle(name, options = {}) {
    const entry = this.map.get(name)
    if (entry) return entry
    if (!options.create) throw new DOMException('not found', 'NotFoundError')
    const file = new FakeFile(name)
    this.map.set(name, file)
    return file
  }
  async *values() { yield* this.map.values() }
}

const ok = (label, condition, extra = '') => console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`)

/* 1. 目录名清洗 */
const name = mod.caseFolderName('C题\u3000微网与外部电网电力调控策略', '数模演易')
ok('目录名：全角空格折半角', name === 'C题 微网与外部电网电力调控策略', name)
ok('目录名：非法字符被替换', !/[\\/:*?"<>|]/.test(mod.caseFolderName('a/b\\c:d*e?f"g<h>i|j', 'x')))
ok('目录名：空标题走兜底', mod.caseFolderName('   ', '数模演易') === '数模演易')

/* 2. 建目录树 + 写文件（含多级子目录） */
const rootDir = new FakeDir('Desktop')
const tree = await mod.openCaseTree({ root: rootDir, caseName: name })
ok('建目录：题目 / data / output 都在', [...rootDir.map.keys()].join(',') === name && [...tree.caseDir.map.keys()].sort().join(',') === 'data,output')

await mod.writeAll(tree.outputDir, [
  { path: '1/附件1_预处理后.xlsx', bytes: new Uint8Array([1, 2, 3]) },
  { path: 'result1.xlsx', bytes: new Uint8Array([9]) },
])
const readBack = await mod.readTree(tree.outputDir)
ok('写盘：保留 output 子层级', readBack.map(f => f.path).sort().join(',') === '1/附件1_预处理后.xlsx,result1.xlsx', readBack.map(f => f.path).join(','))
ok('写盘：内容一致', readBack.find(f => f.path === '1/附件1_预处理后.xlsx').bytes.join() === '1,2,3')

/* 3. 越界写入必须被拒 */
let rejected = false
try { await mod.writeFileTo(tree.outputDir, '../逃出去.txt', new Uint8Array([0])) } catch { rejected = true }
ok('写盘：拒绝 .. 越界路径', rejected)

/* 4. data 目录写赛题数据后能读回来（模拟「本机 data 优先」那条分支） */
await mod.writeAll(tree.dataDir, [{ path: '1.xlsx', bytes: new Uint8Array([7, 7]) }])
const data = await mod.readTree(tree.dataDir)
ok('data：写入后可读', data.length === 1 && data[0].bytes.length === 2)

/* 5. 不支持环境的降级判断 */
ok('能力探测：无 window 时返回 false', mod.supportsLocalFolder() === false)

await rm(outFile, { force: true })
