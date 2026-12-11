import type { ResultCategory } from '@/api/outsourcedCases'
import type { SupportGroup } from '@/utils/caseSupportGroups'

/**
 * 板块文件。
 *
 * order / title / note 是 2026-10-23 新增的运行顺序元数据（代码板块用）：
 * 小白打开案例页要能看出「先跑哪个、这一步干什么」，所以除了文件名还要标题与说明。
 * 后端 storeFiles 把代码元数据与文件路径一起存进 filesJson。
 */
export type UploadFile = {
  name: string
  text: string
  size: number
  /** 运行顺序（1 基）。提交时按列表顺序重排，编辑时按它还原顺序 */
  order?: number
  /** 代码分组（global / problem1..4）：决定落盘子目录，也决定页面上归到哪一题 */
  step?: string
  groupLabel?: string
  /** 给人看的步骤标题，如「数据预处理」；空则显示文件名 */
  title?: string
  /** 一句话说明，如「读附件1，产出 clean.xlsx」 */
  note?: string
  path?: string
  url?: string
}

/**
 * 走「前端读成文本 → JSON 提交」通道的板块。
 *
 * 代码自 2026-10-26 起改为按题分组（codeGroups），不再走这条平铺通道；
 * 附件走二进制暂存 + attachmentFiles。这里只剩实训教程和复现。
 */
export type UploadSection = 'guide' | 'replay'

/**
 * 成果分类定义（2026-10-23）。
 *
 * 与后端 SmyyCaseAssetService 的 ALLOWED_EXTENSIONS / MAX_BYTES 严格对应；
 * 论文常开，表格 / 代码 / 图片按需添加。单文件上限：表格 50MB，其余 30MB。
 */
export interface ResultCategoryDef {
  key: ResultCategory
  label: string
  hint: string
  exts: string[]
  accept: string
  maxMB: number
}

/** 成果条目：text 用于文本类，token 用于本轮新上传的二进制，path 用于库里已有的文件。 */
export interface ResultFile {
  key: string
  name: string
  size: number
  category: ResultCategory
  kind: 'text' | 'binary'
  text?: string
  token?: string
  path?: string
  url?: string
  mime?: string
  supportGroup?: SupportGroup
  sandboxSourceKey?: string
  uploading?: boolean
  error?: string
}

/**
 * 题目附件条目（2026-10-26）。
 *
 * 与成果条目的区别：附件没有「分类」概念（它就是题目给的输入），
 * 所以不套 ResultCategory，字段也更少；三种形态与成果一致：
 * text（纯文本）、token（本轮新上传的二进制）、path（库里已有的）。
 */
export interface AttachmentFile {
  key: string
  name: string
  size: number
  kind: 'text' | 'binary'
  text?: string
  token?: string
  path?: string
  url?: string
  mime?: string
  uploading?: boolean
  error?: string
}

/**
 * 代码按题分组（2026-10-26）。
 *
 * 为什么改成分组：原来代码是一个平铺列表 + 一次多选，提交时按序号自动命名
 * p3_case_code_02_v21.py，谁也看不出这是哪一题的、干什么用的。
 * 现在和「可视化演示」一样按题分块（全局 / 问题一…），每题可以放多个文件，
 * 后端落盘到 <protoId>/code/<step>/，目录与页面结构一一对应。
 */
export interface CodeGroup {
  id: number
  /** 落盘子目录名：global / problem1..problem9 */
  step: string
  /** 给人看的组标题，如「全局 / 预处理」「问题一」 */
  label: string
  files: UploadFile[]
}

/** 板块状态键：五个正文板块 + 原题 + 题目附件 */
export type SectionKey = 'original' | 'guide' | 'animation' | 'code' | 'result' | 'replay' | 'attachments'
