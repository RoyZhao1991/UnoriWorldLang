// Pure black-box check. Only the public CLI reads or executes WorldLang code.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const cwd = fileURLToPath(new URL('../../', import.meta.url))
const file = 'tests/energy-author/cell.wl'
const cli = (op, ...args) => execFileSync(process.execPath, ['wl.mjs', op, file, ...args], {cwd, encoding:'utf8'})
assert.deepEqual(JSON.parse(cli('check','--json')), [])
const equations = cli('inspect','--equations')
assert.equal(equations.match(/∂₁ interfaceEnergy\(/g)?.length, 4)
for (const node of ['near','mid','far','film','bath']) assert.ok(equations.includes('['+node+']'))

function reference(i) {
  const x=i-3, q=x*0.75, v=x*1.25, k=0.625+i/16, h=0.75-i/16
  const g=2+i/4, rho=0.5+i/8, e=x/8
  // Invert the two contacts separately and sum the voltage drops.
  const sNear=0.125+Math.asinh(q/(2*k))
  const sFar=sNear+q*rho-e+Math.asinh(q/(4*k))
  // Eliminate both rail voltages. Only d = film - bath is unknown.
  function bridge(d) {
    const bWet=2*k*Math.sinh(d-e), bBack=-2*h*Math.sinh(d+e), bLeak=0.375*d
    const cross=bWet-bBack+bLeak
    const bFilm=(g*v-cross)/(g+0.5), bBath=(0.25*v+cross)/(0.25+1/rho)
    return {bFilm,bBath,bFeed:g*(v-bFilm),bDrain:bBath/rho,bWet,bBack,bLeak}
  }
  const gap = d => { const {bFilm,bBath}=bridge(d); return bFilm-bBath-d }
  let lo=-16, hi=16
  assert.ok(gap(lo)>0 && gap(hi)<0)
  for (let n=0;n<80;n++) {
    const d=(lo+hi)/2
    if (gap(d)>0) lo=d
    else hi=d
  }
  assert.ok(Math.abs(gap((lo+hi)/2))<1e-12)
  return {sNear,sFar,sLeft:q,sPath:q,sRight:-q,...bridge((lo+hi)/2)}
}

function exec(ticks, opts) {
  const out=cli('exec','--ticks',String(ticks),...opts)
  const values=Object.fromEntries([...out.matchAll(/^cell\.(\w+) = (\S+)$/gm)].map(([,key,val])=>[key,Number(val)]))
  assert.equal(values.frameNo,ticks)
  return values
}

for (const name of ['first.wl.txt','cell.wl']) {
  const src=readFileSync(new URL(name,import.meta.url),'utf8')
  const tokens=src.match(/[A-Za-z_]\w*|\d+(?:\.\d+)?|->|\S/g)
  console.log(name, {lines:src.trimEnd().split('\n').length,bytes:Buffer.byteLength(src),lexicalTokens:tokens.length})
}
const tolerance=4e-6
const failures=[]
for (const opts of [[],['-O0']]) {
  let maxError=0, maxResidual=0, checked=0
  for (let ticks=1;ticks<=7;ticks++) {
    const r=exec(ticks,opts), expected=reference(ticks-1)
    for (const p of ['s','b']) {
      const tag=[opts[0]??'default',ticks,p].join('/')
      if (r[p+'Status']!==0) {
        failures.push([tag,'status',r[p+'Status'],'residual',r[p+'Residual']])
        continue
      }
      const residual=r[p+'Residual']
      assert.ok(residual>=0 && residual<=tolerance,tag+' residual '+residual)
      maxResidual=Math.max(maxResidual,residual)
      for (const [key,val] of Object.entries(expected)) if (key.startsWith(p)) {
        const error=Math.abs(r[key]-val)
        assert.ok(error<=tolerance,tag+' '+key+' '+r[key]+' expected '+val)
        maxError=Math.max(maxError,error)
        checked++
      }
    }
  }
  // At tick 13 h reaches zero. The author-supplied domain must reject the bridge.
  const invalid=exec(13,opts)
  assert.equal(invalid.bStatus,2)
  assert.equal(invalid.sStatus,0)
  console.log(opts[0]??'default',{checked,maxError,maxResidual,invalidStatus:invalid.bStatus})
}
assert.deepEqual(failures,[])
