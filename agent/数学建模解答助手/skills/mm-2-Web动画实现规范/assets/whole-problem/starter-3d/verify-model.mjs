import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const data = JSON.parse(fs.readFileSync(new URL('./data.json', import.meta.url), 'utf8'));
const ctx = { globalThis: {} };
vm.runInNewContext(fs.readFileSync(new URL('./model.js', import.meta.url), 'utf8'), ctx);
const { CaseModel } = ctx.globalThis;

const out = CaseModel.derive(data, data.defaultState);
assert.ok(Number.isFinite(out.point.current), 'current metric must be finite');
assert.ok(out.curve.length >= 10, 'curve must contain sampled points');
console.log(JSON.stringify({ status: 'PASS', current: out.point.current, baseline: out.point.baseline }));
