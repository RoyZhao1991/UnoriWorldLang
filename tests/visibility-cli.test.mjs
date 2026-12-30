import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';

const file=p=>fileURLToPath(new URL(p,import.meta.url));
const entry=file('./optimization-24h/active-ranges/wave.wl');
const run=(cmd,...args)=>execFileSync(process.execPath,[file('../wl.mjs'),cmd,entry,'--cache-visibility',...args],{encoding:'utf8'});

test('inspect reports the extra attachment, web and build preserve the chosen plan',t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-depth-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const report=JSON.parse(run('inspect'));
  assert.deepEqual(report.visibilityCache,{enabled:true,bytesPerPixel:4,gradeDepthEliminated:true});
  assert.equal(report.frameMath[0].shared.invariantChecks[0].eliminatedPerStep,4);
  const page=join(dir,'show.html'),module=join(dir,'show.wasm');
  run('web','--verify','-o',page);
  run('build','--verify','-o',module);
  const opts={verify:validate,cacheVisibility:true};
  assert.equal(readFileSync(page,'utf8'),webPage(compile(entry,{...opts,portable:true})));
  assert.deepEqual(readFileSync(module),Buffer.from(compile(entry,opts).wasm));
});
