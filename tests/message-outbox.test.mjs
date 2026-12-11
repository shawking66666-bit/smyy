import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')
const bundle = await build({ entryPoints: [path.join(root, 'src/utils/analysis/messageOutbox.ts')],
  bundle: true, platform: 'browser', format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"' } })
const { createMessageOutbox } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const tick = () => new Promise(resolve => setTimeout(resolve, 0))
function setup(t, overrides = {}) {
  const calls = []
  const outbox = createMessageOutbox({
    ready: async () => 'ready',
    upload: async file => { calls.push(['upload', file.name]); return { ref: '@uploads/' + file.name } },
    send: async (text, signal, accepted) => { calls.push(['send', text]); accepted(); return { ok: true, note: '' } },
    interrupt: async () => { calls.push(['interrupt']) }, ...overrides,
  }, 1_000_000)
  t.after(() => outbox.dispose())
  return { outbox, calls }
}

test('统一发送 空闲时不打断并正常上传附件', async t => {
  const { outbox, calls } = setup(t)
  await outbox.submit('检查数据', [new File(['a'], '数据.csv')]); await tick()
  assert.deepEqual(calls.map(call => call[0]), ['upload', 'send'])
  assert.match(calls[1][1], /@uploads\/数据.csv/)
})

test('受理未知保持核对且阻止重复发送，迟到回执后继续原队列', async t => {
  let confirm
  let count = 0
  const { outbox } = setup(t, { send: async (_text, _signal, accepted) => {
    count++
    if (count === 1) { confirm = accepted; return { ok: false, pending: true, note: '正在核对受理' } }
    accepted()
    return { ok: true, note: '' }
  } })
  outbox.enqueue('原指令', [])
  outbox.enqueue('下一条', [])
  await tick()
  const first = outbox.state.items[0]
  assert.equal(first.status, 'confirming')
  outbox.update(first.id, '不能编辑重发')
  outbox.remove(first.id)
  outbox.resume()
  await outbox.pump()
  assert.equal(first.text, '原指令')
  assert.equal(outbox.state.items.length, 2)
  assert.equal(count, 1)
  confirm()
  await tick()
  assert.equal(first.status, 'sent')
  assert.equal(count, 2)
})

for (const action of ['dispose', 'stop']) {
  test(`${action} 后迟到回执不再改变核对中的队列`, async t => {
    let confirm
    const { outbox } = setup(t, { send: async (_text, _signal, accepted) => {
      confirm = accepted
      return { ok: false, pending: true, note: '正在核对受理' }
    } })
    outbox.enqueue('原指令', [])
    await tick()
    await outbox[action]()
    const status = outbox.state.items[0].status
    confirm()
    assert.equal(outbox.state.items[0].status, status)
    assert.notEqual(status, 'sent')
  })
}

test('普通发送 忙时不打断 空闲后按顺序发送', async t => {
  let busy = true
  const { outbox, calls } = setup(t, {
    ready: async () => busy ? 'busy' : 'ready',
    interrupt: async () => { calls.push(['interrupt']); busy = false },
  })
  outbox.enqueue('旧队列', []); await tick()
  await outbox.submit('新要求', []); await tick()
  assert.deepEqual(calls, [])
  assert.equal(outbox.state.items[1].status, 'queued')
  assert.match(outbox.state.items[1].note, /本轮结束/)
  busy = false
  await outbox.pump(); await outbox.pump()
  assert.deepEqual(calls, [['send', '旧队列'], ['send', '新要求']])
})

test('明确打断 停止失败保留新消息且不发送', async t => {
  const { outbox, calls } = setup(t, {
    ready: async () => 'busy', interrupt: async () => { throw Error('停止不可用') },
  })
  await outbox.submit('新要求', [], 'interrupt'); await tick()
  assert.deepEqual(calls, [])
  assert.equal(outbox.state.items[0].status, 'queued')
  assert.equal(outbox.state.paused, true)
  assert.match(outbox.state.note, /停止失败/)
})

test('统一发送 确认卡等待处理 不自动打断', async t => {
  const { outbox, calls } = setup(t, { ready: async () => 'gate' })
  await outbox.submit('新要求', []); await tick()
  assert.deepEqual(calls, [])
  assert.match(outbox.state.items[0].note, /确认卡/)
})

test('统一发送 状态查询失败保留消息供重试', async t => {
  const { outbox, calls } = setup(t, { ready: async () => { throw Error('查询失败') } })
  await outbox.submit('新要求', [])
  assert.deepEqual(calls, [])
  assert.equal(outbox.state.items[0].status, 'failed')
  assert.equal(outbox.state.items[0].note, '查询失败')
})

test('明确打断 可打断当前仍在流式接收的消息', async t => {
  let busy = false
  const { outbox, calls } = setup(t, {
    ready: async () => busy ? 'busy' : 'ready',
    send: async (text, signal, accepted) => {
      calls.push(['send', text]); accepted()
      if (text === '长任务') {
        busy = true
        await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
      }
      return { ok: true, note: '' }
    },
    interrupt: async () => { calls.push(['interrupt']); busy = false },
  })
  await outbox.submit('长任务', []); await tick()
  await outbox.submit('补充要求', []); await tick()
  assert.deepEqual(calls, [['send', '长任务']])
  await outbox.submit('改方向', [], 'interrupt'); await tick(); await outbox.pump()
  assert.deepEqual(calls, [['send', '长任务'], ['interrupt'], ['send', '改方向']])
})

test('文字和文件先上传再同发 引用来自真实上传结果', async t => {
  const { outbox, calls } = setup(t)
  outbox.enqueue('检查数据', [new File(['a'], '数据.csv')])
  await tick()
  assert.deepEqual(calls, [['upload', '数据.csv'], ['send', '检查数据\n\n本条消息的附件：\n数据.csv：@uploads/数据.csv']])
  assert.equal(outbox.state.items[0].status, 'sent')
})
test('仅附件也能发送', async t => {
  const { outbox, calls } = setup(t)
  outbox.enqueue('', [new File(['a'], 'input.csv')]); await tick()
  assert.match(calls[1][1], /^请读取这些附件/)
})
test('忙时保留队列 可编辑取消 按顺序发送', async t => {
  let busy = true
  const { outbox, calls } = setup(t, { ready: async () => busy ? 'busy' : 'ready' })
  const a = outbox.enqueue('旧要求', [])
  const b = outbox.enqueue('取消这条', [])
  outbox.enqueue('第三条', [])
  await tick(); assert.equal(calls.length, 0)
  outbox.update(a, '新要求'); outbox.remove(b); busy = false
  await outbox.pump(); await outbox.pump()
  assert.deepEqual(calls.map(call => call[1]), ['新要求', '第三条'])
})
test('确认卡保持排队 不擅自提交或取消', async t => {
  const { outbox, calls } = setup(t, { ready: async () => 'gate' })
  outbox.enqueue('还有一个问题', []); await tick()
  assert.equal(outbox.state.items[0].status, 'queued')
  assert.match(outbox.state.items[0].note, /确认卡/)
  assert.equal(calls.length, 0)
})
test('显式补发确认表单优先于暂停队列中的后续指令', async t => {
  const { outbox, calls } = setup(t)
  outbox.state.paused = true
  outbox.enqueue('继续下一步', [])
  outbox.enqueue('补发表单', [], { next: true })
  assert.deepEqual(calls, [])
  outbox.resume()
  await tick()
  assert.deepEqual(calls[0], ['send', '补发表单'])
})
test('附件部分失败不发正文 重试复用成功文件', async t => {
  let fail = true; const uploads = []; const sent = []
  const { outbox } = setup(t, {
    upload: async file => { uploads.push(file.name); if (file.name === 'b.csv' && fail) throw Error('网络断开'); return { ref: '@uploads/' + file.name } },
    send: async text => { sent.push(text); return { ok: true } },
  })
  const id = outbox.enqueue('两份数据', [new File(['a'], 'a.csv'), new File(['b'], 'b.csv')]); await tick()
  assert.equal(sent.length, 0); assert.equal(outbox.state.items[0].status, 'failed')
  fail = false; outbox.update(id, '两份数据'); outbox.resume(); await tick()
  assert.deepEqual(uploads, ['a.csv', 'b.csv', 'b.csv']); assert.equal(sent.length, 1)
})
test('已受理但执行失败 不允许重试造成重复指令，无后续排队时不暂停队列', async t => {
  let sends = 0
  const { outbox } = setup(t, { send: async (text, signal, accepted) => { sends++; accepted(); return { ok: false, note: '工具失败' } } })
  const id = outbox.enqueue('执行', []); await tick()
  assert.equal(outbox.state.items[0].status, 'sent')
  assert.equal(outbox.state.paused, false)
  outbox.update(id, '重复'); outbox.resume(); await tick()
  assert.equal(sends, 1)
})
test('停止失败保持暂停 打断消息不能抢发', async t => {
  const { outbox, calls } = setup(t, { interrupt: async () => { throw Error('服务不可用') } })
  outbox.state.paused = true
  const id = outbox.enqueue('新要求', [])
  await outbox.interruptAndSend(id)
  assert.equal(calls.length, 0); assert.equal(outbox.state.paused, true)
  assert.match(outbox.state.note, /停止失败/)
})
test('打断先停止 后等待空闲 优先发送指定消息', async t => {
  const { outbox, calls } = setup(t)
  outbox.state.paused = true
  outbox.enqueue('稍后做', [])
  const id = outbox.enqueue('现在改方向', [])
  await outbox.interruptAndSend(id); await tick()
  assert.deepEqual(calls.slice(0, 2), [['interrupt'], ['send', '现在改方向']])
})
test('取消正在检查空闲的消息 不能继续上传发送', async t => {
  let resolve
  const { outbox, calls } = setup(t, { ready: () => new Promise(r => { resolve = r }) })
  const id = outbox.enqueue('撤回', [])
  outbox.remove(id); resolve('ready'); await tick()
  assert.equal(calls.length, 0); assert.equal(outbox.state.items.length, 0)
})
test('切任务销毁队列后 异步上传完成不能发到新会话', async t => {
  let finishUpload
  const { outbox, calls } = setup(t, { upload: () => new Promise(resolve => { finishUpload = resolve }) })
  outbox.enqueue('旧任务', [new File(['a'], 'a.csv')]); await tick()
  outbox.dispose(); finishUpload({ ref: '@uploads/a.csv' }); await tick()
  assert.equal(calls.length, 0)
})
test('实际发送未结束时 第二条绝不并发发送', async t => {
  let finish; const sends = []
  const { outbox } = setup(t, { send: (text, signal, accepted) => { sends.push(text); accepted(); return new Promise(resolve => { finish = resolve }) } })
  outbox.enqueue('第一条', []); await tick(); outbox.enqueue('第二条', [])
  await outbox.pump(); assert.deepEqual(sends, ['第一条'])
  finish({ ok: true }); await tick(); void outbox.pump(); await tick()
  assert.deepEqual(sends, ['第一条', '第二条']); finish({ ok: true })
})
