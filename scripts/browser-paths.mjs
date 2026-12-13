import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'

export function browserExecutable() {
  const explicit = process.env.SMYY_BROWSER_PATH || process.env.SMYY_PROBE_BROWSER || process.env.CHROME_PATH
  if (explicit) return explicit
  const candidates = process.platform === 'win32'
    ? [
        join(process.env.PROGRAMFILES || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
        join(process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
        join(process.env.LOCALAPPDATA || join(homedir(), 'AppData/Local'), 'Google/Chrome/Application/chrome.exe'),
      ]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']
  const found = candidates.find(candidate => existsSync(candidate))
  if (!found) throw new Error('找不到浏览器，请设置 SMYY_BROWSER_PATH 为浏览器可执行文件路径')
  return found
}

export function loadPlaywright() {
  const require = createRequire(import.meta.url)
  if (process.env.SMYY_PLAYWRIGHT_MODULE) return require(process.env.SMYY_PLAYWRIGHT_MODULE)
  let entry
  try {
    entry = require.resolve('playwright')
  } catch {
    // 保留现有 Codex 宿主工具作为可选来源；独立环境可显式配置包路径。
    const host = join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
    if (existsSync(host)) entry = createRequire(host).resolve('playwright')
  }
  if (!entry) throw new Error('找不到 Playwright，请设置 SMYY_PLAYWRIGHT_MODULE 为现有 playwright 包的绝对路径，或在项目安装该工具')
  return require(entry)
}
