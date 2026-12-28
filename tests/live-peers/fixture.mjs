// Compile one equation and three small lists of input values. The server
// has no route to provide chart coefficients to a browser.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,readdirSync} from 'node:fs';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {bandTargets} from '../equation/band-reference.mjs';
import {equationModel} from '../../src/equation-model.mjs';
import {packTargets,planMap} from '../../src/equation-patches.mjs';
import {browserBuilder} from '../../src/inverse-web.mjs';

const example=join(ROOT,'tests/equation/search.wl');
const evidence=join(ROOT,'evidence/equation/inverse');
const read=name=>JSON.parse(readFileSync(join(evidence,name+'.json')));
export const reference=t=>read('tick-'+t);

// Keep TSL's resource names and entry wrapper byte-for-byte consistent
// with the existing solver adapter. The archived spec hash checks the
// entire result, including the kernel text and binding layout.
function bindings(plan){
  const names=['dst','atlas','targets'];
  const declarations=names.map((key,i)=>'@group(0) @binding('+(i+1)+') var<storage,'+
    (i?'read':'read_write')+'> '+key+':array<vec4f>;').join('\n');
  const code=plan.jobs[0].code;
  assert.ok(code.startsWith(declarations));
  const prefix='@compute @workgroup_size(64) fn run(@builtin(global_invocation_id) id:vec3u)';
  const [module,body,...rest]=code.split(prefix);
  assert.ok(body&&rest.length===0);
  const link=s=>s.replace(/\b(dst|atlas|targets)(?=\s*\[)/g,'$1.value');
  const lib='\n\n'+link(module.slice(declarations.length)),entry='fn run(id:vec3u) -> void '+link(body);
  return {bindings:names,tsl:{size:64,lib,entry}};
}

// JSON normalizes negative zero. Preserve signed zero in the numeric
// inputs passed to the compiled expression, including at the origin.
const numbers=a=>a.map(x=>Object.is(x,-0)?'-0':x);
export function fixture(){
  const base=read('peers').header;
  const {inputs,output,groups}=base;
  const candidates=readdirSync(evidence).filter(s=>/^tick-\d+\.json$/.test(s))
    .map(s=>read(s.slice(0,-5)));
  const ticks=base.expected.map(hash=>{
    const matches=candidates.filter(r=>r.digest===hash);
    assert.equal(matches.length,1,'Expected unique independently verified state');
    return matches[0].header.t;
  });
  assert.equal(ticks.length,3);assert.equal(new Set(ticks).size,ticks.length);
  const frames=[],targets=[],expected=[];
  const source=digest(readFileSync(join(ROOT,'tests/equation/law.wl')));
  let execution,plan;
  for(const [i,t] of ticks.entries()){
    const q=bandTargets(t),record=reference(t),{header:h,summary:s}=record;
    assert.ok(s.ok&&s.failures===0&&s.queries===q.count&&s.verified===q.count);
    assert.equal(s.paths,s.expected);assert.equal(s.verifiedPaths,s.expected);
    assert.equal(s.within1,s.energy.requested);assert.ok(s.energy.maxBound<=.01);
    assert.equal(h.t,t);assert.equal(h.source,source);
    assert.deepEqual(h.domain,q.domain);
    assert.deepEqual(h.parameters,JSON.parse(JSON.stringify(q.parameters)));
    const current=planMap(q.domain,h.config,h.map.bytes/16)(q.count,h.capacity);
    assert.equal(digest(JSON.stringify(current)),h.plan);
    current.buffers[0].count=inputs[0].count;
    plan??=current;assert.deepEqual(current,plan);
    const packed=packTargets(q.targets);
    assert.equal(digest(packed),h.targets);assert.equal(h.targets,base.payloads[2*i+1]);
    assert.equal(record.digest,base.expected[i]);
    assert.equal(record.device.size,output.count*16);
    assert.equal(q.count,groups*64);
    assert.equal(packed.byteLength,inputs[1].count*16);
    if(!execution)execution=equationModel(example,'law.refract',q.parameters).execution;
    const parameters=numbers(q.parameters.flat());
    assert.equal(parameters.length,execution.parametersAt.flat().length);
    frames.push({t,parameters,config:h.config,domain:q.domain});
    targets.push(Buffer.from(packed.buffer,packed.byteOffset,packed.byteLength));
    expected.push({t,rawBytes:h.map.bytes,raw:h.atlas,table:base.payloads[i*2],
      targets:h.targets,output:record.digest});
  }
  const binding=bindings(plan);
  const bytes=inputs.map(b=>b.count*16);
  const prior={plan,inputs,output,...binding,frames:base.frames,bytes:ticks.flatMap(()=>bytes)};
  assert.equal(digest(JSON.stringify(prior)),base.spec);
  assert.equal(digest(plan.jobs[0].code),base.kernel);
  const generate=browserBuilder([execution.source]);
  const spec={plan,inputs,output,...binding,frames,values:numbers(execution.values),
    slots:execution.parametersAt.flat()};
  return {spec,targets,generate,expected,base};
}
