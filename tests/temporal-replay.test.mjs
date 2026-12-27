import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';

test('10.04 native checkpoint scene compiles with stable static and dynamic slot counts',()=>{
  const source=new URL('temporal-replay.wl',import.meta.url).pathname;
  const c=compile(source,{portable:true,verify:validate});
  assert.ok(c.proof.ok);
  assert.ok(c.meta.checkpoint);
  assert.equal(c.meta.nStatic,1);
  const p=instantiate(c);p.init();
  for(let i=0;i<16;i++){
    p.tick();p.view(0,317,179);
    assert.equal(p.i32[c.meta.layout.n_dyn.addr>>2],2);
  }
  const output=webPage(compile(source,{portable:true,release:true}));
  assert.ok(output.includes('historyDownloads'));
  assert.ok(output.includes('Invalid temporal checkpoint'));
});
