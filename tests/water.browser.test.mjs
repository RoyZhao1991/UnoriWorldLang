import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ROOT} from './util.mjs';

test('offline water comparison replays interactions and preserves each side of the split',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'wl-water-test-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  mkdirSync(join(cwd,'evidence'));
  for(const script of ['examples/water/build.mjs','toolkits/water/interaction.mjs','toolkits/water/spots.mjs']){
    execFileSync(process.execPath,[join(ROOT,script)],{cwd,timeout:120000});
  }
});
