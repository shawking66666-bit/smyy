import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/utils/chatEnter.ts', import.meta.url), 'utf8')
const { handleChatEnter } = await import('data:text/javascript;base64,' + Buffer.from(ts.transpile(source, { module: ts.ModuleKind.ESNext })).toString('base64'))

for (const [name, input, expected, prevented] of [
  ['Enter 发送', { key: 'Enter' }, 1, 1],
  ['Shift+Enter 保留换行', { key: 'Enter', shiftKey: true }, 0, 0],
  ['输入法选词不发送', { key: 'Enter', isComposing: true }, 0, 1],
  ['229 兼容路径不发送', { key: 'Enter', keyCode: 229 }, 0, 1],
  ['普通键不拦截', { key: 'a' }, 0, 0],
  ...['ctrlKey', 'altKey', 'metaKey'].map(key => [key + ' 不触发普通发送', { key: 'Enter', [key]: true }, 0, 0]),
]) {
  test(name, () => {
    let sent = 0, blocked = 0
    handleChatEnter({ ...input, preventDefault() { blocked++ } }, () => sent++)
    assert.equal(sent, expected)
    assert.equal(blocked, prevented)
  })
}
