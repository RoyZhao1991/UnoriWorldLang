import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {compile} from '../../src/compile.mjs';
import {instantiate} from '../../wl.mjs';
import {ports} from '../../runtime/ports.js';
import {validate} from '../../verify/index.mjs';

function load(file){
  const c=compile(fileURLToPath(new URL(file,import.meta.url)),{release:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  const p=instantiate(c);
  p.init();
  const {api}=ports(p);
  return {plan:c.report.networks[0].spatial,balances:c.report.networks[0].balances,
    run(values){api.write(values);p.tick();return api.read();}};
}

// Slice the moving brush into 16 strips of width 1/8 mm. All displacements
// are exact multiples of that width. This avoids the compiled box classifier.
// Each pad branch is a contact resistance and a return resistance in series.
// At the brush these two branches are in parallel with its own return.
function physical({position,gap,drive,contact,leak,reference,via}){
  let l=0,r=0;
  if(gap===0)for(let i=0;i<16;i++){
    const x=position+(i+.5)/8;
    if(x>0&&x<2)l+=.25;
    if(x>3&&x<5)r+=.25;
  }
  const free=12-l-r;
  const gl=1+leak*(12-l),gr=2+leak*(12-r),gb=via+leak*free;
  const rl=l*contact?1/(l*contact)+1/gl:Infinity;
  const rr=r*contact?1/(r*contact)+1/gr:Infinity;
  const voltage=drive/(gb+1/rl+1/rr);
  const left=voltage/rl,right=voltage/rr;
  return {volts:[reference+voltage,reference+left/gl,reference+right/gr],
    amps:[-left,right,-gb*voltage],areas:[l,r,free],direction:l?3:0};
}

test('an authored DC law infers moving contact and leakage like a series/parallel reference circuit',t=>{
  const {plan,balances,run}=load('wiper.wl');
  assert.equal(plan.module,'dc');
  assert.deepEqual(plan.bodies,['brush','left','right']);
  assert.equal(plan.candidates.length,6);
  assert.deepEqual(balances.map(b=>b.node),plan.bodies);
  assert.deepEqual(balances[0],{node:'brush',outgoing:['second'],incoming:['first','direct'],injections:['drive']});
  assert.equal(plan.candidates.filter(c=>c.probe).length,3);
  const unshifted=[];
  for(const reference of [0,-2.25]){
    let count=0,maxVoltage=0,maxCurrent=0,maxResidual=0,overFiveMicroamps=0;
    for(const [contact,leak,gap] of [[2,1/32,0],[.5,0,0],[0,1/8,0],[8,.25,0],[2,1/16,1/1024]]){
      for(const drive of [-3,0,1,4]){
        for(let i=-20;i<=44;i++){
          const v={position:i/8,gap,drive,contact,leak,reference,via:.25};
          const e=physical(v);
          const a=run(v);
          assert.equal(a.code,0,JSON.stringify(v));
          if(reference===0)unshifted.push(a.amps);
          else assert.deepEqual(a.amps,unshifted[count]);
          assert.deepEqual(a.areas,e.areas);
          assert.equal(a.direction,e.direction);
          // Bound the extra error of a shifted reference by propagating
          // the measured endpoint voltage rounding through I=G*(Va-Vb).
          // A 32 S contact magnifies a 0.16 µV difference into 5.12 µA.
          const dv=a.volts.map((x,k)=>Math.abs(x-e.volts[k]));
          const [lA,rA,free]=e.areas;
          const rounding=reference===0?[0,0,0]:[
            contact*lA*(dv[0]+dv[1]),contact*rA*(dv[0]+dv[2]),(v.via+leak*free)*dv[0]
          ];
          const allowance=rounding.reduce((x,y)=>x+y,0);
          for(let k=0;k<3;k++){
            const di=Math.abs(a.amps[k]-e.amps[k]);
            if(di>5e-6)overFiveMicroamps++;
            assert.ok(dv[k]<1e-6&&di<2e-6,JSON.stringify({v,e,a}));
            maxVoltage=Math.max(maxVoltage,dv[k]);
            maxCurrent=Math.max(maxCurrent,di);
          }
          const [l,r,b]=a.amps;
          const balance=Math.abs(-l+r-b-drive);
          assert.ok(balance<2e-6&&a.mismatch<2e-6+allowance);
          maxResidual=Math.max(maxResidual,balance,a.mismatch);
          count++;
        }
      }
    }
    assert.equal(count,1300);
    assert.equal(overFiveMicroamps,0);
    t.diagnostic(JSON.stringify({reference,count,maxVoltage,maxCurrent,maxResidual,overFiveMicroamps}));
  }
});

test('invalid overlap, negative conductance and floating brush have distinct diagnostics',()=>{
  const {run}=load('wiper.wl');
  const unresolved=run({position:1.5,reference:2**16});
  assert.equal(unresolved.code,4);
  assert.ok(unresolved.mismatch>0);
  const connected={position:1.5,gap:0,drive:1,contact:2,leak:0,reference:0,via:0};
  for(const [patch,status] of [[{gap:-.25},8],[{contact:-1},10],[{leak:-1},10],
    [{via:-1},10],[{gap:1/1024},11],[{contact:0},11],[{position:5},11]]){
    assert.equal(run({...connected,...patch}).code,status);
    const recovery=run(connected);
    assert.equal(recovery.code,0);
    assert.deepEqual(recovery.areas,[1,1,10]);
  }
});

test('a different two-pad program reuses exactly the same law with no probes or hand-written equations',()=>{
  const {plan,run}=load('junction.wl');
  assert.equal(plan.module,'electrical');
  assert.equal(plan.candidates.length,3);
  assert.ok(plan.candidates.every(c=>!c.probe));
  for(const current of [4,0,-3,1/16,16]){
    const state=run({current,separation:0});
    assert.equal(state.code,0);
    // A 4 mm² contact at 2 S/mm², followed by a 2 S via.
    assert.ok(Math.abs(state.volts-(1.25+current*(1/8+1/2)))<2e-6);
    assert.equal(run({separation:.125}).code,11);
  }
});
