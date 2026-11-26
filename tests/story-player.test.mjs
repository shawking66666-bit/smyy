import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import '../agent/数学建模解答助手/skills/mm-2-Web动画实现规范/assets/whole-problem/runtime/story-player.js'

test('S2讲解暂停保留当前位置与剩余时间，继续不重放，完成可重播，销毁停止推进', async () => {
  const applied = []
  let displayed = ''
  let finished
  const completion = new Promise(resolve => { finished = resolve })
  const player = S2Story.create({
    steps: ['first', 'second'], duration: 150,
    onStep(step) { applied.push(step); displayed = step },
    onStatus(status) { if (status === 'finished') finished() },
  })
  try {
    player.play()
    await delay(20)
    player.pause()
    const remaining = player.remainingMs
    assert.ok(remaining > 0 && remaining < 150)
    await delay(180)
    assert.equal(player.remainingMs, remaining)
    assert.deepEqual(applied, ['first'])
    displayed = 'manual selection'
    player.play()
    assert.equal(displayed, 'manual selection')
    assert.deepEqual(applied, ['first'])
    assert.ok(player.remainingMs <= remaining)
    await completion
    assert.deepEqual(applied, ['first', 'second'])
    assert.equal(player.status, 'finished')
    player.replay()
    assert.equal(displayed, 'first')
    player.dispose()
    await delay(180)
    assert.deepEqual(applied, ['first', 'second', 'first'])
    assert.equal(player.status, 'disposed')
  } finally {
    player.dispose()
  }
})
