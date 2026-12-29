import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {compile} from '../src/compile.mjs';
import {explainNetwork} from '../src/network.mjs';
import {explainFocus} from '../src/equation-trace.mjs';
import {ROOT,build} from './util.mjs';

function networks(file){
  const c=compile(resolve(ROOT,file));
  assert.deepEqual(c.diags.json(),[]);
  return c.report.networks;
}

test('local heat trace keeps the override, both balance signs and other coupled unknowns',()=>{
  const ns=networks('examples/heat-contact/main.wl'),snapshot=structuredClone(ns);
  const whole=explainNetwork(ns[0]),partial=explainFocus(ns,'seam');
  assert.equal(partial,explainFocus(ns,'main.assembly.seam'));
  assert.equal(partial,explainFocus(ns,'assembly.seam'));
  assert.match(partial,/override > inferred > default/);
  assert.match(partial,/localRule\).gain \* \(core - sink\)/);
  assert.match(partial,/\[core\] intoPad \+ seam/);
  assert.match(partial,/\[sink\] .* - seam/);
  assert.match(partial,/sparse elimination \[core, pad, sink\]/);
  assert.doesNotMatch(partial,/\[pad\]|direct = exposed/);
  for(const line of partial.split('\n').filter(l=>l.includes(' = ')))
    assert.ok(whole.split('\n').includes(line),line);
  assert.match(explainFocus(ns,'direct'),/covered\(core\) from area\(core, pad\) \+ area\(core, sink\) before policy/);
  assert.equal(whole,explainNetwork(ns[0]));
  assert.deepEqual(ns,snapshot);
});

test('unprobed spatial pairs and reversed electrical probes retain the generated orientation',()=>{
  const bare=networks('tests/spatial-author/bare.wl');
  const pair=explainFocus(bare,'cap,die');
  assert.match(pair,/q\(die, cap\) = between\(die, cap, jointProperties\(room\)\).gain \* \(die - cap\)/);
  assert.doesNotMatch(pair,/\$exchange|\[rail\]/);
  assert.equal(pair.slice(pair.indexOf('\n')),explainFocus(bare,'die,cap').slice(pair.indexOf('\n')));
  const electric=networks('tests/retain-circuit/contact.wl');
  const gain=explainFocus(electric,'gain');
  assert.match(gain,/publish gain = seam_info.gain on status == 0/);
  assert.match(gain,/override > rule > inferred > default/);
  assert.match(gain,/between\(properties\(sink\), properties\(source\).*local, user\).gain \* \(source - sink\)/);
  assert.match(gain,/\[source\] capacity\(source\).*\/ tick \+ seam/);
  assert.match(gain,/\[sink\].* - seam = 0/);
});

test('retained publication and vector projections resolve to their own quantities',()=>{
  const ns=networks('examples/form-order/main.wl');
  const hot=explainFocus(ns,'main.transfer.hot');
  assert.match(hot,/publish hot = source on status == 0/);
  assert.match(hot,/\[source\].*previous\(source\).*carry\(source\).* = watts/);
  assert.doesNotMatch(hot,/publish cold|\[plate\]/);
  const packed=networks('tests/retain-circuit/packed.wl');
  const low=explainFocus(packed,'low'),current=explainFocus(packed,'current');
  for(const node of ['left','middle','right'])assert.ok(low.includes('['+node+'] capacity('));
  for(const probe of ['supply','out'])assert.ok(current.includes('  '+probe+' = '));
  assert.doesNotMatch(current,/exposed\(/);
});

test('known boundaries and specified flows do not merge independent solver contexts',()=>{
  const c=build(`network tee(source:f32){
    fixed reference=0.0
    node east,west,idle
    link a(east,reference)=1.0
    link b(west,reference)=2.0
    link c(idle,reference)=3.0
    flow pump(east,west)=source
    solve east,west
  }`);
  assert.deepEqual(c.diags.json(),[]);
  const ns=c.report.networks;
  const local=explainFocus(ns,'a');
  assert.match(local,/scalar balance \[east\]/);
  assert.doesNotMatch(local,/west|idle/);
  const pump=explainFocus(ns,'pump');
  assert.match(pump,/pump = source/);
  assert.match(pump,/scalar balance \[east\]/);
  assert.match(pump,/scalar balance \[west\]/);
  assert.doesNotMatch(pump,/idle/);
  assert.match(explainFocus(ns,'idle'),/no selected system/);
});

test('nonlinear optics prints the compiled sign, guard and solver without unrelated layers',()=>{
  const ns=networks('examples/optical-route/main.wl');
  const middle=explainFocus(ns,'route.middle');
  assert.match(middle,/∂₁ light.path\(\(entry - exit\), glass.index, glass.depth\)/);
  const guard=ns[0].derivations[0].guard;
  assert.ok(guard&&middle.includes('light.path requires '+guard));
  assert.match(middle,/damped Newton/);
  assert.doesNotMatch(middle,/water.depth|air.depth/);
});

test('ambiguous and unknown targets produce usable diagnostics, global publications stay unresolved',()=>{
  const a=networks('tests/network-blind/foyer.wl');
  const b=networks('tests/network-blind/buffer.wl');
  const overlap='hall';
  assert.throws(()=>explainFocus([...a,...b],overlap),/Ambiguous.*foyer.ventilation.*buffer.ventilation/);
  assert.equal(explainFocus([...a,...b],'foyer.ventilation.'+overlap),explainFocus(a,overlap));
  assert.throws(()=>explainFocus(a,'missing'),/Unknown.*foyer.ventilation/);
  assert.throws(()=>explainFocus(a,''),/Expected/);
  const ns=networks('tests/retain-circuit/packed.wl');
  ns[0].retained.publish.error='residual';
  const result=explainFocus(ns,'error');
  assert.match(result,/local dependencies unavailable for residual/);
  assert.doesNotMatch(result,/solver context/);
});

// Explicit opt-in keeps the production compiler and default tests independent
// of a tokenizer. Count the literal stdout, including its final newline.
if(process.env.WL_FOCUS_TOKENS==='1')test('measure full and local equation output with o200k_base',async t=>{
  const {createRequire}=await import('node:module');
  const {execFileSync}=await import('node:child_process');
  const tokens=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
  const cases=[
    ['examples/heat-contact/main.wl','seam'],
    ['examples/form-order/main.wl','hot'],
    ['examples/charge-relay/main.wl','gain'],
    ['examples/optical-route/main.wl','middle'],
    ['tests/spatial-author/bare.wl','cap,die'],
    ['tests/network-blind/foyer.wl','hall'],
    ['tests/network-blind/buffer.wl','hall']
  ];
  let full=0,local=0;
  for(const [file,target] of cases){
    const run=(...args)=>execFileSync(process.execPath,['wl.mjs','inspect',file,'--equations',...args],
      {cwd:ROOT,encoding:'utf8'});
    const all=run(),focused=run('--focus',target);
    assert.equal(focused,explainFocus(networks(file),target)+'\n');
    const before=tokens.encode(all).length,after=tokens.encode(focused).length;
    t.diagnostic(JSON.stringify({file,target,before,after}));
    full+=before;local+=after;
  }
  t.diagnostic(JSON.stringify({full,local}));
});
