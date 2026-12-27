import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,VIEW} from './util.mjs';

const base='storage xs:[i32;4]\nstate n:i32=0\nstate pair:[i32;2]=[0;2]\nstate cond:bool=true\n';
test('readback checks type, shape, phase, index, conditions and single writer',()=>{
  for(const code of [
    'readback start -> pair = xs[3]',
    'readback start -> cond = xs[0]',
    'readback tick -> n = xs[cond]',
    'readback tick -> n = xs[n] when n',
    'readback tick -> n = missing[0]',
    'readback tick -> xs = xs[0]',
    'readback frame -> n = xs[0]',
    'input port:i32=0\nreadback tick -> port = xs[0]',
    'readback tick -> n = xs[0]\nreadback tick -> n = xs[1]',
    'compute seed(i) tick -> xs{return i}\nreadback start -> n = xs[0]',
    'compute seed(i) frame -> xs{return i}\nreadback tick -> n = xs[0]'
  ])assert.ok(diagnose(base+code+VIEW).some(d=>d.code==='E0263'),code);
  const reads=build(base+'readback start -> pair = xs[2]\nreadback tick -> pair = xs[n] when cond').meta.compute.readbacks;
  assert.equal(reads[1].words,2);
  assert.equal(reads[0].addr,reads[1].addr);
  assert.ok(reads[1].index&&reads[1].flag);
});
test('immutable inputs have a content identity even at the same addresses',()=>{
  const code=v=>'const first:[i32;4]=['+v+';4]\nstorage src:[i32;4] from first';
  const a=build(code(1)).meta.compute,b=build(code(2)).meta.compute;
  assert.ok(a.buffers[0].immutable);
  assert.notEqual(a.constants,b.constants);
});
test('statistics are read-only, checkpoint triggers must be distinct private booleans',()=>{
  for(const code of [
    'observe perf\non tick(dt){perf.cpu_ms=1.0}',
    'observe a\nobserve b',
    'state flag:bool=false\ncheckpoint when flag restore when flag',
    'state flag:bool=false\nstate counter:i32=0\ncheckpoint when flag restore when counter',
    'state flag:bool=false\ninput v:bool=false\ncheckpoint when v restore when flag'
  ])assert.ok(diagnose(code+VIEW).some(d=>d.severity==='error'),code);
});
