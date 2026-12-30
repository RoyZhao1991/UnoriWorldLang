import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// Web pages embed ES modules. Isolate VM support from the parent test process.
const runner=fileURLToPath(new URL('optimization-24h/mask-depth/run.mjs',import.meta.url));
test('changing fragment sample coverage invalidates resolved distance and AO independently of shadows',()=>{
  const report=JSON.parse(execFileSync(process.execPath,[
    '--no-warnings','--experimental-vm-modules','--unhandled-rejections=strict',runner,
  ],{encoding:'utf8'}));
  assert.equal(report.pages,13);
  assert.equal(report.frames,65);
});
