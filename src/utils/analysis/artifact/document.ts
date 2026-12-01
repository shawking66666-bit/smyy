import type { ArtifactFile } from './render'
import { artifactFileName } from './file'

export type DocumentRole = 'analysis' | 'paper' | 'paper-outline' | 'backfill' | 'paper-tables'

export function findCompanionPdf(path: string, files: ArtifactFile[]): ArtifactFile | undefined {
  const stem = path.replace(/\.[^.]+$/, '')
  return files.find(file => /\.pdf$/i.test(file.path) && file.path.replace(/\.[^.]+$/, '') === stem)
}

/** 只认稿件约定；目录里的说明、清单不能作为主稿导出。 */
export function documentRoleOf(f: ArtifactFile): DocumentRole | null {
  const fileName = artifactFileName(f)
  if (!/\.(md|markdown|txt|rst|docx?|pdf)$/i.test(fileName)) return null
  const path = f.path.replace(/\\/g, '/').toLowerCase()
  const name = fileName.replace(/\.[^.]+$/, '').toLowerCase()
  if (/^(paper_outline|论文框架|论文初稿框架)(?:[_\- .]|$|v\d)/.test(name)) return 'paper-outline'
  if (/^(backfill_list|待回填清单|回填清单)(?:[_\- .]|$)/.test(name)) return 'backfill'
  if (/^(paper_tables|论文表格)(?:[_\- .]|$)/.test(name)) return 'paper-tables'
  if (/^(paper|thesis|manuscript|论文|论文稿|论文初稿)(?:[_\- .]|$|v\d)/.test(name)) return 'paper'
  if (/^(readme|inventory|input_digest|digest|facts|delivery)(?:[_\- .]|$)/.test(name)) return null
  if (/^(analysis|分析|全局分析|问题[一二三四五六七八九十百零〇两\d]+分析)(?:[_\- .]|$|v\d)/.test(name) || /\/analysis\//.test(path)) return 'analysis'
  return null
}

export function documentVersion(name: string): string {
  return /(?:^|[_\- .])v(\d+(?:[._]\d+)*)/i.exec(name)?.[1].replace(/_/g, '.') ?? ''
}

/** Filename labels describe the supplied draft; they do not establish independent QA. */
export function documentState(f: ArtifactFile): string {
  const name = artifactFileName(f)
  if (/(?:^|[_\-.])SELFTEST(?:[_\-.]|$)/i.test(name)) return '自检版'
  if (/(?:^|[_\-.])PARTIAL(?:[_\-.]|$)/i.test(name)) return '待完善'
  if (documentRoleOf(f) === 'paper-outline') return '框架 · 待审核'
  return documentRoleOf(f) === 'paper' ? '论文稿 · 待审核' : ''
}
