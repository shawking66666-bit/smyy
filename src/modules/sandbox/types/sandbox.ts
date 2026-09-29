/** 产物树节点（后端 SessionArtifactController 返回） */
export interface ArtifactNode {
  name: string
  /** 相对路径；**回传后端时必须原样使用**（artifacts-dir 可配，不能硬编码前缀） */
  path: string
  type: 'file' | 'dir'
  size?: number
  modifiedAt?: string
  children?: ArtifactNode[]
}

/** 文件内容读取结果 */
export interface ArtifactContent {
  path: string
  content: string
  size?: number
  /** 二进制或超限时后端只回占位说明 → 前端要标明「不可预览」 */
  truncated?: boolean
  binary?: boolean
}

/** 附件（上传后返回） */
export interface AttachmentItem {
  fileId: string
  /** 后端引用的 ASCII 名，**不要当展示名** */
  ref: string
  /** 原始文件名 —— 展示一律用这个 */
  fileName: string
  size: number
  uploadedAt?: string
}

/** 附件白名单（与后端 AttachmentController.ALLOWED_EXTENSIONS 保持一致） */
export const ALLOWED_EXTENSIONS = [
  'txt', 'md', 'markdown', 'json', 'csv', 'tsv',
  'py', 'java', 'js', 'ts', 'tsx', 'jsx', 'html', 'css', 'sql', 'xml', 'yaml', 'yml', 'sh',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'png', 'jpg', 'jpeg',
] as const

/** 单文件上限（MB）—— 与后端 MAX_ATTACH_BYTES（20MB）一致 */
export const ATTACH_MAX_MB = 20
