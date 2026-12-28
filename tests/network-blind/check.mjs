import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('../../', import.meta.url))
const cli = (...args) => execFileSync(process.execPath, ['wl.mjs', ...args], {cwd, encoding: 'utf8'})
const limit = 3e-5
// Closed forms by hand, in terms of the first inter-room flow.
// No shared code with the compiler, generated system or runtime solver.
function reference(name, fan) {
  if (name === 'foyer') {
    const q = (534 - 15 * fan) / 38
    const hallPa = (78 - q) / 3.75
    return {hallPa, foyerPa: (fan + q) / 2, feedLps: (36 - hallPa) / 0.4, transferLps: q}
  }
  const q = (2520 - 100 * fan) / 247
  const hallPa = (fan + q) / 1.75
  return {lockPa: hallPa + 1 + (q - 6) / 1.5, returnLps: hallPa / 0.8, entryLps: q, exitLps: q - 6}
}

function balances(name, r) {
  if (name === 'foyer') return [
    r.feedLps - r.hallPa / 0.8 - r.transferLps - 12,
    r.transferLps + r.speed - r.foyerPa / 0.5
  ]
  const hall = r.returnLps * 0.8
  const foyer = r.lockPa + 3 + r.entryLps / 2
  return [
    (36 - hall) / 2 + r.exitLps + r.speed - r.returnLps - 12,
    (36 - foyer) / 0.4 - r.entryLps - r.speed - foyer / 0.5,
    r.entryLps - r.exitLps - 6
  ]
}

for (const name of ['foyer', 'buffer']) {
  const path = 'tests/network-blind/' + name + '.wl'
  assert.deepEqual(JSON.parse(cli('check', path, '--json')), [])
  for (const mode of [[], ['-O0']]) {
    const stats = {pressureError: 0, flowError: 0, imbalance: 0, residual: 0}
    const series = []
    for (let ticks = 1; ticks <= 8; ticks++) {
      const out = cli('exec', path, '--ticks', String(ticks), ...mode)
      const r = Object.fromEntries([...out.matchAll(/^\w+\.(\w+) = (\S+)$/gm)].map(([, k, v]) => [k, Number(v)]))
      const fan = 9 * ticks
      assert.equal(r.speed, fan)
      assert.equal(r.status, 0)
      for (const [key, expected] of Object.entries(reference(name, fan))) {
        const type = key.endsWith('Pa') ? 'pressureError' : 'flowError'
        stats[type] = Math.max(stats[type], Math.abs(r[key] - expected))
      }
      stats.imbalance = Math.max(stats.imbalance, ...balances(name, r).map(Math.abs))
      stats.residual = Math.max(stats.residual, Math.abs(r.residual))
      for (const [key, value] of Object.entries(stats)) {
        assert.ok(value <= limit, [name, mode, ticks, key, value].join(' '))
      }
      series.push(r)
    }
    for (const key of name === 'foyer' ? ['transferLps'] : ['entryLps', 'exitLps']) {
      assert.ok(series[0][key] > 0 && series.at(-1)[key] < 0, key + ' did not reverse')
    }
    console.log(name, mode[0] ?? 'default', JSON.stringify(stats))
  }
}
