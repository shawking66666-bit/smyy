/**
 * 时间展示口径：后端 Instant 序列化成 ISO UTC（如 2026-11-17T05:47:00Z），
 * 直接 slice 前 16 位会显示成 UTC 时间，比北京时间少 8 小时。
 * 统一经 Date 解析后按浏览器本地时区格式化，避免各页面各写一套、格式还不一致。
 */

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 转成 `YYYY-MM-DD HH:mm` 本地时间；无效值回落为空串或原值 */
export function formatLocalMinute(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 转成 `YYYY-MM-DD HH:mm:ss` 本地时间，需要到秒时使用 */
export function formatLocalSecond(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${formatLocalMinute(value)}:${pad(date.getSeconds())}`
}
