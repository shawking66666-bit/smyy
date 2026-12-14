import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const { createPinia } = require('pinia')
const source = fs.readFileSync(new URL('../src/stores/member.ts', import.meta.url), 'utf8')
const compiled = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })

function storeWith(api) {
  const mocks = {
    '@/stores/user': { useUserStore: () => ({ isLogged: true, user: { username: 'student' } }) },
    '@/api/http': { ApiError: Error },
    '@/api/member': { memberApi: api },
  }
  const exports = {}
  new Function('require', 'exports', compiled)(id => mocks[id] ?? require(id), exports)
  return exports.useMemberStore(createPinia())
}

function snapshot(personal, team, spent = 0, teamSpent = 0) {
  return { balance: personal, teamBalance: team, totalBalance: personal + team, spent, teamSpent,
    pointsGating: true, ownedPapers: [], ownedCasePacks: [], chargedWorks: [] }
}

for (const [entry, apiName, owned, before, after] of [
  ['ensurePaperUnlocked', 'unlockPaper', 'ownedPapers', snapshot(400, 0), snapshot(398, 0, 2)],
  ['ensureCasePackUnlocked', 'unlockCasePack', 'ownedCasePacks', snapshot(100, 400), snapshot(100, 390, 0, 10)],
  ['ensureWorkCharged', 'chargeWork', 'chargedWorks', snapshot(100, 20), snapshot(70, 0, 30, 20)],
]) {
  test(entry + ' 同步余额、消耗和权益，返回页面无需再次扣费', async () => {
    let current = before
    let charges = 0
    const store = storeWith({
      overview: async () => structuredClone(current),
      [apiName]: async key => { charges++; current = { ...after, [owned]: [key] } },
    })
    assert.equal(await store[entry]('key'), true)
    await store.ensureLoaded()
    assert.deepEqual([store.balance, store.teamBalance, store.totalBalance, store.personalSpent, store.teamSpent],
      [after.balance, after.teamBalance, after.totalBalance, after.spent, after.teamSpent])
    assert.equal(await store[entry]('key'), true)
    assert.equal(charges, 1)
  })
}

test('迟到的旧快照不能覆盖较新的余额，退出时作废在途请求', async () => {
  const pending = []
  const store = storeWith({ overview: () => new Promise(resolve => pending.push(resolve)) })
  const old = store.refresh()
  const latest = store.refresh()
  pending[1](snapshot(398, 0))
  await latest
  pending[0](snapshot(400, 0))
  await old
  assert.equal(store.totalBalance, 398)
  const late = store.refresh()
  store.reset()
  pending[2](snapshot(398, 0))
  await late
  assert.equal(store.overview, null)
})
