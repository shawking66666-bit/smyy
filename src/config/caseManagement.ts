import type { ResultCategoryDef } from '@/types/caseManagement'

export const RESULT_CATEGORY_DEFS: ResultCategoryDef[] = [
  {
    key: 'paper',
    label: '论文',
    hint: 'PDF / HTML / TXT / Markdown / Word',
    exts: ['pdf', 'html', 'htm', 'txt', 'md', 'markdown', 'docx'],
    accept: '.pdf,.html,.htm,.txt,.md,.markdown,.docx',
    maxMB: 30,
  },
  {
    key: 'table',
    label: '表格成果',
    hint: 'Excel / CSV',
    exts: ['xlsx', 'xls', 'csv'],
    accept: '.xlsx,.xls,.csv',
    maxMB: 50,
  },
  {
    key: 'code',
    label: '代码成果',
    hint: 'PY / R / M / JS / TS / Java / IPYNB / SH',
    exts: ['py', 'r', 'm', 'js', 'ts', 'java', 'ipynb', 'sh', 'txt'],
    accept: '.py,.r,.m,.js,.ts,.java,.ipynb,.sh,.txt',
    maxMB: 30,
  },
  {
    key: 'image',
    label: '图片成果',
    hint: 'PNG / JPG / WEBP / GIF / SVG',
    exts: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'],
    accept: '.png,.jpg,.jpeg,.webp,.gif,.svg',
    maxMB: 30,
  },
  {
    key: 'data',
    label: '数据文件',
    hint: 'CSV / Excel / JSON / DAT / MAT / ZIP',
    exts: ['csv', 'xlsx', 'xls', 'json', 'txt', 'dat', 'mat', 'zip', 'rar', '7z', 'parquet'],
    accept: '.csv,.xlsx,.xls,.json,.txt,.dat,.mat,.zip,.rar,.7z,.parquet',
    maxMB: 100,
  },
  {
    key: 'file',
    label: '支撑材料',
    hint: 'CSV / JSON / TXT / Excel / PDF / ZIP 等案例交付文件',
    exts: ['csv', 'json', 'txt', 'xlsx', 'xls', 'pdf', 'zip', 'dat', 'mat', 'parquet', 'log', 'md', 'markdown', 'html', 'htm', 'docx'],
    accept: '.csv,.json,.txt,.xlsx,.xls,.pdf,.zip,.dat,.mat,.parquet,.log,.md,.markdown,.html,.htm,.docx',
    maxMB: 20,
  },
]

/** 直接读成文本的扩展名；其余走二进制暂存上传。 */
export const TEXT_EXTS = ['html', 'htm', 'txt', 'md', 'markdown']

/** 其他板块（实训教程 / 代码 / 复现 / 演示）的单文件上限：与「单文件 30MB」一致。 */
export const SECTION_MAX_MB = 30

/* ── 原题 ──────────────────────────────────────────────────────── */

export const ORIGINAL_MAX_MB = 30

/** 附件支持全格式（赛题附件很杂），单文件 100MB。 */
export const ATTACHMENT_MAX_MB = 100
