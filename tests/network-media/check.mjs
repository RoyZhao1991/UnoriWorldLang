import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const root = resolve(dir, '../..')
const wl = (...args) => execFileSync(process.execPath, ['wl.mjs', ...args], { cwd: root, encoding: 'utf8' })
const paths = [
  {
    name: 'pair', layers: [[1.5, 2], [1.33, 1]], start: 0, end: 0.015625,
    positions: { hit: 1 }, momenta: { flux: 0 }
  },
  {
    name: 'stack', layers: [[1.33, 1], [1, 0.75], [1.5, 2], [1.4, 0.25]],
    start: 0.0078125, end: -0.015625,
    positions: { near: 1, far: 3 }, momenta: { interior: 1, outgoing: 3 }
  }
]

// Minimize the paraxial optical path in double precision. Drop the constant
// sum(n*d). No network equations, conductances or linear solver are used.
function reference({ layers, start, positions, momenta }, end) {
  const x = [start, ...Array(layers.length - 1).fill(start), end]
  function segment(i, shift = 0) {
    const [n, d] = layers[i]
    const slope = (x[i+1] - (x[i] + shift)) / d
    return n * d * slope ** 2 / 2
  }
  const path = () => layers.reduce((s, _, i) => s + segment(i), 0)
  const h = 1 / 256
  let delta = Infinity
  for (let cycle = 0; cycle < 500 && delta > 1e-14; cycle++) {
    delta = 0
    for (let j = 1; j < layers.length; j++) {
      const base = x[j], center = path()
      x[j] = base - h
      const low = path()
      x[j] = base + h
      const high = path()
      // Locate the minimum of the unique parabola through three samples.
      const step = h * (low - high) / (2 * (low + high - 2 * center))
      x[j] = base + step
      delta = Math.max(delta, Math.abs(step))
    }
  }
  assert.ok(delta <= 1e-14, 'optical path did not converge')
  const expected = {}
  for (const [key, i] of Object.entries(positions)) expected[key] = x[i]
  for (const [key, i] of Object.entries(momenta)) {
    // Endpoint derivative with respect to the upstream coordinate.
    expected[key] = (segment(i, h) - segment(i, -h)) / (2 * h)
  }
  const slope = Math.max(...layers.map(([, d], i) => Math.abs(x[i+1] - x[i]) / d))
  assert.ok(slope < 0.02, 'test leaves small-angle regime')
  return { expected, slope }
}

function run(file, ...flags) {
  const report = wl('exec', file, '--ticks', '1', ...flags)
  const fields = [...report.matchAll(/^\w+\.(\w+) = (\S+)$/gm)]
  return Object.fromEntries(fields.map(([, key, value]) => [key, Number(value)]))
}

function change(text, oldValue, newValue) {
  assert.equal(text.split(oldValue).length, 2, 'expected a unique fixture value')
  return text.replace(oldValue, newValue)
}

const tmp = mkdtempSync(join(dir, '.check-'))
try {
  for (const test of paths) {
    const { name, layers, start, end } = test
    const file = join(dir, name + '.wl'), variant = join(tmp, name + '.wl')
    const source = readFileSync(file, 'utf8')
    assert.deepEqual(JSON.parse(wl('check', file, '--json')), [])
    const report = wl('inspect', file, '--equations')
    assert.equal([...report.matchAll(/^\s*\[\w+\].* = 0$/gm)].length, layers.length - 1)
    let maxError = 0, maxResidual = 0, maxSlope = 0
    const cases = [end, start, 2 * start - end]
    for (const target of cases) {
      const { expected, slope } = reference(test, target)
      maxSlope = Math.max(maxSlope, slope)
      const literal = target === 0 ? '0.0' : String(target)
      writeFileSync(variant, change(source, ',' + end + ')', ',' + literal + ')'))
      const input = target === end ? file : variant
      const actual = run(input)
      assert.deepEqual(actual, run(input, '-O0'))
      assert.equal(actual.status, 0)
      assert.ok(actual.residual >= 0 && actual.residual <= 1e-7)
      maxResidual = Math.max(maxResidual, actual.residual)
      for (const [key, value] of Object.entries(expected)) {
        const error = Math.abs(actual[key] - value)
        assert.ok(error <= 1e-7, name + '.' + key + ' expected ' + value + ', got ' + actual[key])
        maxError = Math.max(maxError, error)
      }
    }
    const illegal = ['0.0,depth:2.0', '-1.5,depth:2.0', '1.5,depth:0.0', '1.5,depth:-2.0', '-1.5,depth:-2.0']
    for (const value of illegal) {
      writeFileSync(variant, change(source, '1.5,depth:2.0', value))
      assert.equal(run(variant).status, 2, 'invalid layer accepted ' + value)
    }
    console.log(JSON.stringify({ name, cases, rejected: illegal.length, maxError, maxResidual, maxSlope }))
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
