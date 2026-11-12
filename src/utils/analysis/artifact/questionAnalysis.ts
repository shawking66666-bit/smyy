import type { ArtifactFile } from './render'

/** 逐问台账是完整分析的依据；子会话目录和文件版本号本身不证明阶段完成。 */
export async function resolveQuestionAnalyses(
  files: ArtifactFile[],
  read: (path: string) => Promise<string | null | undefined>,
): Promise<ArtifactFile[]> {
  const result = files.map(file => ({ ...file }))
  const groups = new Map<string, Array<ArtifactFile & { directory: string }>>()
  for (const file of result) {
    const match = /^(.*\/([^/]+\/questions\/q\d+))\/(?:analysis\/)?[^/]+\.(?:md|markdown|rst|txt)$/i.exec(file.path.replace(/\\/g, '/'))
    if (!match) continue
    file.analysisVisibility = 'unverified'
    const group = groups.get(match[2]) ?? []
    group.push(Object.assign(file, { directory: match[1] }))
    groups.set(match[2], group)
  }
  await Promise.all([...groups.values()].map(async group => {
    const directories = [...new Set(group.map(file => file.directory))]
    const states = directories.map(directory => ({ directory,
      file: files.find(file => file.path.replace(/\\/g, '/') === `${directory}/state.json`),
    })).filter(entry => entry.file)
    // 主会话的逐问台账优先于合并树里的子会话副本。
    states.sort((a, b) => a.directory.split('/').length - b.directory.split('/').length || b.file!.updatedAt - a.file!.updatedAt)
    const authority = states[0]
    if (!authority) return
    const state = await readRecord(authority.file!.path, read)
    if (!state) return
    if (state.status !== 'ANALYSIS_DONE') {
      if (['ANALYSIS_INITIAL', 'MODEL_PICKED', 'STALE'].includes(String(state.status))) {
        for (const file of group) {
          if (file.directory === authority.directory) file.analysisVisibility = 'initial'
        }
      }
      return
    }
    const manifestFile = files.find(file => file.path.replace(/\\/g, '/') === authority.directory + '/analysis_result.json')
    const manifest = manifestFile ? await readRecord(manifestFile.path, read) : null
    const pointers = Array.isArray(state.primary_artifacts) && state.primary_artifacts.length
      ? state.primary_artifacts : manifest?.primary_artifacts
    if (!Array.isArray(pointers)) return
    for (const pointer of pointers) {
      if (typeof pointer !== 'string') continue
      const path = pointer.replace(/\\/g, '/').replace(/^\.\//, '')
      const candidates = group.filter(file => file.path.replace(/\\/g, '/') === path ||
        file.path.replace(/\\/g, '/') === `${authority.directory}/${path}` || file.path.replace(/\\/g, '/').endsWith('/' + path))
      candidates.sort((a, b) => Number(b.path === path) - Number(a.path === path) ||
        Number(b.directory === authority.directory) - Number(a.directory === authority.directory) || b.updatedAt - a.updatedAt)
      if (candidates[0]) candidates[0].analysisVisibility = 'complete'
    }
    if (group.some(file => file.analysisVisibility === 'complete')) {
      const previous = state.supersedes ?? manifest?.supersedes
      const oldPath = typeof previous === 'string' ? previous.replace(/\\/g, '/').replace(/^\.\//, '') : ''
      for (const file of group) {
        if (file.analysisVisibility === 'complete') continue
        const path = file.path.replace(/\\/g, '/')
        file.analysisVisibility = oldPath && (path === oldPath || path === authority.directory + '/' + oldPath) ? 'historical' : 'initial'
      }
    }
  }))
  return result
}

async function readRecord(path: string, read: (path: string) => Promise<string | null | undefined>): Promise<Record<string, unknown> | null> {
  try {
    const text = await read(path)
    if (!text) return null
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch { return null }
}
