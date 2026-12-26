// Rule proofs for all inputs (the float rules run over every 32-bit pattern, so this file takes several seconds).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyRules } from '../verify/index.mjs';
import { NOISE } from '../verify/rules.mjs';
test('every rewrite the folder performs is proved for all inputs; every deliberately unsound rule is rejected with a replayed witness', async () => {
  const r = await verifyRules(); assert.deepEqual(r.wrongFolds, []); assert.ok(r.constantFolds > 3000); assert.ok(r.rewrites >= 20); assert.deepEqual(r.sound.filter(x => !x.proved).map(x => x.name), []);
  assert.deepEqual(r.unsound.filter(x => x.proved || !x.witness).map(x => x.name), []); assert.deepEqual(r.unsound[0].witness, { inputs: 'x = -2147483648, y = -1', before: 'trap', after: '0' }); assert.match(r.unsound.find(x => x.name === 'f32.add(x, 0.0) -> x').witness.inputs, /x = -0.0/); assert.ok(r.ok);
});
test('lib/noise.wl steps by exactly the constants proved above', () => {
  const src = readFileSync(new URL('../lib/noise.wl', import.meta.url), 'utf8'), { k, ...steps } = NOISE; for (const [name, d] of Object.entries(steps)) assert.equal(+src.match(new RegExp(`const ${name}: i32 = (-?\\d+)`))[1], Math.imul(d, k)); assert.match(src, new RegExp(`\\* ${NOISE.STEP_X} \\+ i32\\(i\\.y\\) \\* ${NOISE.STEP_Y} \\+ i32\\(i\\.z\\) \\* ${NOISE.STEP_Z}\\) \\* ${k}`));
});
