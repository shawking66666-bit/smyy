import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { updateConversationSession, updateConversationChat } from '../scripts/port/conversation-recovery.mjs'

const session = fs.readFileSync(new URL('../src/legacy/prototype/workbench/session.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const chat = fs.readFileSync(new URL('../src/legacy/prototype/workbench/chat.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('局部生成幂等且源头与产物同步', () => {
  assert.equal(updateConversationSession(session), session)
  assert.equal(updateConversationChat(chat), chat)
  const old = '      if(ref&&H.reuse) H.reuse(ref);'
  assert.match(updateConversationSession(old), /H.reconnect[\s\S]*H.reuse/)
})

test('实际刷新恢复函数先连接再读产物，不等待产物 Promise 完成', async () => {
  const tree = ts.createSourceFile('session.ts', session, ts.ScriptTarget.Latest, true)
  const fn = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'resumeAssetsSoon')
  const calls = []
  let resolveReuse
  const ref = { caseId: 'case' }
  const context = vm.createContext({
    runtime: { workHostId: 'task' }, state: { workTitle: '原题' },
    railSync() {}, artifactCardBoot() {}, analysisRef: () => ref,
    workHost: () => 'host', getAnimationHooks: () => null,
    requestAnimationFrame: callback => callback(),
    getAnalysisHooks: () => ({ resetRuns() { calls.push('reset') },
      reconnect(value, host) { assert.equal(value, ref); assert.equal(host, 'host'); calls.push('reconnect') },
      reuse() { calls.push('reuse'); return new Promise(resolve => { resolveReuse = resolve }) },
    }),
  })
  vm.runInContext(fn.getText(tree).replace(/^export /, '') + '\nresumeAssetsSoon({id:"task"})', context)
  assert.deepEqual(calls, ['reset', 'reconnect', 'reuse'])
  resolveReuse(false)
  await Promise.resolve()
  assert.deepEqual(calls, ['reset', 'reconnect', 'reuse'])
})
