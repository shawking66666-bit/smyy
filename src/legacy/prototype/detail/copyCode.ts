/* eslint-disable */
// @ts-nocheck
export interface CopyableCodeFile {
  text?: string
}

/**
 * 解析当前代码按钮对应的纯文本源码：
 * 优先按 `data-code-idx` 读取原始 `CASE_CODE_FILES[idx].text`（避免受高亮 DOM 影响），
 * 其次读取同卡片 `<pre class="code">` 的文本内容，最后回落到 `runtime.pyCodeCur`。
 */
export function resolveCaseCodeText(
  btn: { dataset?: { codeIdx?: string }; closest?: (selector: string) => any } | null | undefined,
  files: CopyableCodeFile[] = [],
  fallbackText = '',
): string {
  const rawIdx = btn?.dataset?.codeIdx
  if (rawIdx !== undefined && rawIdx !== '') {
    const idx = Number(rawIdx)
    if (Number.isInteger(idx) && idx >= 0 && files[idx]?.text != null) {
      return String(files[idx].text)
    }
  }
  const domText = btn?.closest?.('.card')?.querySelector?.('pre.code')?.textContent
  if (typeof domText === 'string' && domText.length > 0) {
    return domText
  }
  return fallbackText ? String(fallbackText) : ''
}

/** 写入系统剪贴板：优先 Clipboard API，受限或非 HTTPS 上下文回退到 textarea + execCommand。 */
export async function writeClipboardText(text: string): Promise<boolean> {
  if (!text) return false
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 浏览器权限拒绝或非安全上下文时走下方 DOM 兜底
  }
  if (typeof document === 'undefined' || !document.createElement || !document.body) return false
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '-9999px'
  area.style.left = '-9999px'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  let copied = false
  try {
    copied = typeof document.execCommand === 'function' && document.execCommand('copy')
  } catch {
    copied = false
  } finally {
    document.body.removeChild(area)
  }
  return copied
}

/** 执行代码复制并给出真实结果提示（空内容或失败时不误报成功）。 */
export async function performCaseCodeCopy(
  btn: { dataset?: { codeIdx?: string }; closest?: (selector: string) => any } | null | undefined,
  files: CopyableCodeFile[],
  fallbackText: string,
  notify: (message: string) => void,
): Promise<boolean> {
  const text = resolveCaseCodeText(btn, files, fallbackText)
  if (!text) {
    notify('暂无可复制的代码')
    return false
  }
  const ok = await writeClipboardText(text)
  notify(ok ? '代码已复制到剪贴板' : '复制失败，请手动选中复制')
  return ok
}
