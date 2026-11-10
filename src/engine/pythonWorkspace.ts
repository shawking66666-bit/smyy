import type { ArtifactNode } from '@/types/sandbox'
import { solutionCodeRole } from '@/utils/solutionCode'
import type { PythonFile } from './pythonRunner'
import { isRunnable } from './runnable'

const nonSourceDir = /(?:^|\/)(?:selftest|tests?|__pycache__|analysis|animation|paper|qa|truth|input|uploads|data|results?|outputs?|figures|logs|process|tmp|cache|_lifecycle)\//i
const testScript = /(?:^|\/)(?:conftest|test_[^/]*|[^/]*_test|[^/]*selftest[^/]*)\.py$/i
const archiveCode = /(^|\/)source\/code\//i
const subSession = /^sub-[^/]+\//

export function isSolutionSource(path: string): boolean {
  return (/\.(py|ipynb|m|r)$/i.test(path) || isRunnable(path)) && !nonSourceDir.test(path) && !testScript.test(path)
}

function codeRoot(path: string): string | undefined {
  return /^(?:.*?\/)?code\//i.exec(path)?.[0]
}

export function isSolutionConfig(path: string): boolean {
  const root = codeRoot(path) ?? ''
  return ['quality_contract.json', 'config/params.json'].includes(path.slice(root.length))
}

/** Keep the real download path. The child-session prefix only differs in storage. */
export function solutionArtifacts(nodes: ArtifactNode[], requested = '', scope: 'session' | 'package' = 'session'): ArtifactNode[] {
  const selected = new Map<string, ArtifactNode>()
  const root = codeRoot(requested)
  for (const file of flattenArtifacts(nodes)) {
    if (!isSolutionSource(file.path)) continue
    if (scope === 'package' && root && !file.path.startsWith(root)) continue
    if (archiveCode.test(file.path) && !(archiveCode.test(requested) && root && file.path.startsWith(root))) continue
    const key = file.path.replace(subSession, '').replace(archiveCode, '$1code/')
    const current = selected.get(key)
    if (!current || file.path === requested || (current.path !== requested && (
      Number(subSession.test(current.path)) - Number(subSession.test(file.path)) ||
      (file.updatedAt ?? 0) - (current.updatedAt ?? 0)
    ) > 0)) selected.set(key, file)
  }
  return [...selected.values()]
}

/** Preserve backend paths exactly, and reject paths that could escape the virtual workspace. */
export function workspacePath(path: string): string {
  if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0') || path.split('/').some(part => part === '..' || part === '.' || !part)) throw new Error(`不合法的产物路径 ${path}`)
  return path
}
export function flattenArtifacts(nodes: ArtifactNode[]): ArtifactNode[] {
  return nodes.flatMap(node => node.children ? flattenArtifacts(node.children) : node.type === 'file' ? [node] : [])
}
export async function pythonSnapshot(nodes: ArtifactNode[], path: string, code: string, read: (node: ArtifactNode) => Promise<string | Uint8Array>): Promise<PythonFile[]> {
  workspacePath(path)
  const root = codeRoot(path)
  const files = solutionArtifacts(nodes, path, 'package').filter(node => node.path !== path && /\.py$/i.test(node.path))
  if (/(?:^|\/)src\/[^/]+$/i.test(path) && solutionCodeRole(path) === 'questionEntry') {
    files.push(...flattenArtifacts(nodes).filter(node => codeRoot(node.path) === root && isSolutionConfig(node.path)))
  }
  if (files.length > 256) throw new Error('解题代码文件超过 256 个，请精简后运行')
  let size = new TextEncoder().encode(code).byteLength
  const result: PythonFile[] = [{ path, content: code }]
  for (const node of files) {
    workspacePath(node.path)
    if ((node.size ?? 0) > 20 * 1024 * 1024) throw new Error(`文件 ${node.path} 超过 20 MB，暂不支持在浏览器运行`)
    const content = await read(node)
    size += typeof content === 'string' ? new TextEncoder().encode(content).byteLength : content.byteLength
    if (size > 32 * 1024 * 1024) throw new Error('本次运行的数据超过 32 MB，请精简数据或使用服务器环境')
    result.push({ path: node.path, content })
  }
  return result
}
