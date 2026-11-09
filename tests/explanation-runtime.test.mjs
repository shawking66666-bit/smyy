import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createPlayer, computeModel, questionLayers, constraintState, compareState, timelineState } from '../agent/数学建模解答助手/skills/mm-2-Web动画实现规范/templates/explanation-v1/runtime.js'

const base = new URL('../agent/数学建模解答助手/skills/mm-2-Web动画实现规范/templates/explanation-v1/', import.meta.url)
const fixture = (domain = 'allocation', scope = 'question') => JSON.parse(fs.readFileSync(new URL(`examples/${domain}-${scope}.json`, base), 'utf8'))

test('closed interval includes both boundaries and reports each actual violation', () => {
  const spec = fixture('allocation', 'constraint'), c = spec.scenes[0].content
  for (const x of [c.lower, c.upper, 4]) assert.equal(constraintState(c, x).feasible, true)
  assert.deepEqual(constraintState(c, 0), { x: 0, lower_violation: 2, upper_violation: 0, feasible: false })
  assert.deepEqual(constraintState(c, 10), { x: 10, lower_violation: 0, upper_violation: 2, feasible: false })
  const player = createPlayer(spec)
  player.play(); player.explore(0)
  assert.equal(player.snapshot().playing, false)
  assert.match(player.view().feedback, /下界违反量 2\.0/)
  player.jump(2); assert.equal(player.view().model.upper_violation, 4)
  player.explore(8); assert.match(player.view().feedback, /满足/)
  assert.match(player.view().caption, /0\.0/)
  player.reset(); assert.equal(player.view().model.x, 4)
})

test('comparison derives signed deltas and only applies the selected metric criterion', () => {
  const spec = fixture('forecast', 'compare'), player = createPlayer(spec)
  assert.equal(player.view().model.delta, -2)
  assert.equal(player.view().model.preferred, 'right')
  player.play(); player.select('secondary')
  assert.equal(player.view().model.delta, 3)
  assert.equal(player.snapshot().playing, false)
  assert.match(player.view().feedback, /不作优劣/)
  assert.match(player.view().caption, /偏差量/)
  assert.equal(compareState({ left: 0, right: 0, criterion: 'higher' }).preferred, 'neutral')
  assert.equal(compareState({ left: -3, right: -1, criterion: 'higher' }).preferred, 'right')
  player.reset(); assert.equal(player.view().model.id, 'primary')
})

test('process data position changes only on seek or an explicit step action', () => {
  const spec = fixture('allocation', 'process'), player = createPlayer(spec)
  player.seek(1)
  assert.equal(player.snapshot().time_index, 1)
  assert.equal(player.view().model.positions[1].node_id, 'b')
  assert.match(player.view().caption, /对象分流/)
  player.play(); player.jump(3)
  assert.equal(player.snapshot().playing, false)
  assert.equal(player.snapshot().time_index, 1)
  player.jump(2); assert.equal(player.view().model.positions[0].node_id, 'output')
  player.previous(); assert.equal(player.snapshot().time_index, 1)
  player.seek(-1); player.seek(8); assert.equal(player.snapshot().time_index, 1)
  player.reset(); assert.equal(player.snapshot().time_index, 0)
  assert.equal(player.view().model.positions[0].node_id, 'input')
})

test('timeline never reveals future information and freezes decisions after their end', () => {
  const spec = fixture('allocation', 'timeline'), c = spec.scenes[0].content
  assert.deepEqual(timelineState(c, 0).events.map(e => e.revealed), [true, false])
  assert.deepEqual(timelineState(c, 1).decisions.map(d => d.status), ['adjustable', 'future'])
  assert.deepEqual(timelineState(c, 2).decisions.map(d => d.status), ['executed', 'adjustable'])
  const player = createPlayer(spec)
  player.play(); player.seek(2)
  assert.equal(player.snapshot().playing, false)
  assert.equal(player.view().model.events[1].revealed, true)
  assert.match(player.view().caption, /16:00/)
  player.jump(4); assert.equal(player.snapshot().time_index, 2)
  player.jump(0); assert.equal(player.view().model.events[1].revealed, false)
  player.reset(); assert.equal(player.snapshot().time_index, 0)
})

test('a three-scene question preserves each scene data state and resets the complete lecture', () => {
  const spec = fixture('allocation', 'question-flow-time-full'), player = createPlayer(spec)
  player.seek(2); player.scene(1); player.seek(1); player.scene(0)
  assert.equal(player.snapshot().time_index, 0) // First step explicitly declares the initial state.
  player.scene(1); player.jump(spec.scenes[1].steps.length - 1); player.seek(2); player.play(); player.next()
  assert.equal(player.view().scene.template_id, 'question-evidence')
  assert.equal(player.snapshot().playing, true)
  player.select('scope'); assert.match(player.view().caption, /条件/)
  player.reset(); assert.equal(player.view().sceneIndex, 0)
  assert.equal(player.snapshot().time_index, 0)
  assert.equal(player.snapshot().playing, false)
})

test('global question layout follows explicit branches rather than question order', () => {
  const spec = fixture('allocation', 'global-full')
  assert.deepEqual(questionLayers(spec.context.question_map, spec.scenes[1].content.question_ids), [['q01', 'q02'], ['q03']])
  spec.context.question_map.forEach(q => { q.depends_on = [] })
  assert.deepEqual(questionLayers(spec.context.question_map, spec.scenes[1].content.question_ids), [['q03', 'q01', 'q02']])
  const sequential = fixture('forecast', 'global-full')
  assert.deepEqual(questionLayers(sequential.context.question_map, sequential.scenes[1].content.question_ids), [['q01'], ['q02']])
})

test('one player crosses global scenes, selects question/route focus, and resets coherently', () => {
  const spec = fixture('allocation', 'global-full'), player = createPlayer(spec)
  player.play()
  for (let i = 0; i < spec.scenes[0].steps.length; i++) player.next()
  assert.equal(player.view().scene.id, 'questions')
  assert.equal(player.snapshot().playing, true)
  player.select('q03')
  assert.deepEqual(player.snapshot().focus_ids, ['q03'])
  assert.equal(player.view().step.id, 'q03')
  assert.equal(player.snapshot().playing, false)
  player.jump(0)
  player.previous()
  assert.equal(player.view().sceneIndex, 0)
  assert.equal(player.view().stepIndex, spec.scenes[0].steps.length - 1)
  player.scene(2); player.select('verification')
  assert.deepEqual(player.snapshot().focus_ids, ['verification'])
  player.reset()
  assert.equal(player.view().sceneIndex, 0)
  assert.equal(player.view().stepIndex, 0)
  assert.equal(player.snapshot().time_index, 0)
})

test('registered calculations use the actual runtime for linear and quadratic models', () => {
  const linear = fixture().scenes[0].content
  assert.deepEqual(computeModel(linear, 0), { x: 0, y: 0 })
  assert.deepEqual(computeModel(linear, 4), { x: 4, y: 8 })
  const quadratic = fixture('forecast').scenes[0].content
  assert.deepEqual(computeModel(quadratic, -3), { x: -3, y: 9 })
  assert.deepEqual(computeModel(quadratic, 0), { x: 0, y: 0 })
  const spec = fixture(); spec.scenes[0].content.coefficients.b = -4
  const player = createPlayer(spec); player.explore(0)
  assert.match(player.view().feedback, /小于零.*-4\.00/)
})

test('exploration pauses narration and resume/back preserve explored parameters', () => {
  const spec = fixture(); const player = createPlayer(spec)
  player.play(); player.explore(4)
  assert.equal(player.snapshot().playing, false)
  assert.match(player.view().caption, /4\.0.*8\.00/)
  assert.match(player.view().feedback, /大于零.*8\.00/)
  player.play(); player.next(); player.jump(0)
  assert.equal(player.view().model.x, 4)
  assert.equal(player.snapshot().time_index, 0)
  player.explore(0)
  assert.match(player.view().feedback, /等于零.*0\.00/)
  player.reset()
  assert.equal(player.view().model.x, 2)
  assert.equal(player.snapshot().playing, false)
})

test('a configuration revision changes the initial readout and caption through the same runtime', () => {
  const original = fixture()
  const revised = structuredClone(original)
  revised.scenes[0].content.variable.initial = 3
  revised.scenes[0].steps[0].caption = '容量 {{input}} 对应教学服务量 {{output}}'
  const first = createPlayer(original)
  const second = createPlayer(revised)
  assert.equal(first.view().model.x, 2)
  assert.equal(first.view().model.y, 4)
  assert.equal(second.view().model.x, 3)
  assert.equal(second.view().model.y, 6)
  assert.equal(second.view().caption, '容量 3.0 对应教学服务量 6.00')
  second.explore(4)
  assert.equal(second.view().model.y, 8)
  second.reset()
  assert.equal(second.view().model.x, 3)
  assert.equal(second.view().model.y, 6)
  assert.equal(first.view().model.x, 2)
  assert.deepEqual(revised.source_map, original.source_map)
  assert.equal(revised.context.selected_model_id, original.context.selected_model_id)
  assert.equal(revised.result_status, 'pending')
})

test('explicit step action replays a declared baseline, while plain steps do not change time', () => {
  const spec = fixture()
  spec.scenes[0].steps[1].action = { type: 'set-parameter', parameter_id: 'x', value: 3 }
  const player = createPlayer(spec)
  player.explore(6); player.jump(1)
  assert.equal(player.view().model.y, 6)
  player.explore(8); player.jump(1)
  assert.equal(player.view().model.x, 3)
  assert.equal(player.snapshot().time_index, 0)
})

test('snapshots are copies, explain mode cannot recompute, and object focus is selectable', () => {
  const spec = fixture(); spec.scenes[0].mode = 'explain'
  const player = createPlayer(spec)
  player.explore(4)
  assert.equal(player.view().model.x, 2)
  const snapshot = player.snapshot(); snapshot.parameters.x = 100
  assert.equal(player.view().model.x, 2)
  const panorama = createPlayer(fixture('forecast', 'global'))
  panorama.play(); panorama.select('object-1')
  assert.deepEqual(panorama.snapshot().focus_ids, ['object-1'])
  assert.equal(panorama.snapshot().playing, false)
})
