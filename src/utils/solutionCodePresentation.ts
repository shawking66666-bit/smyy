import type { ArtifactNode } from '@/types/sandbox'
import { labelOf } from '@/utils/analysis/artifact/render'
import { solutionCodeRole } from './solutionCode'

export function solutionCodeLabel(file: ArtifactNode): string {
  return labelOf({ ...file, size: file.size ?? 0, updatedAt: file.updatedAt ?? 0 })
}

export function solutionCodeDisplayName(file: ArtifactNode, requestedPath = '', requestedLabel = ''): string {
  if (file.path === requestedPath && requestedLabel) return requestedLabel
  const role = solutionCodeRole(file.path)
  return role === 'questionEntry' || role === 'entry'
    ? solutionCodeLabel(file)
    : file.path.split('/').at(-1) || file.name
}
