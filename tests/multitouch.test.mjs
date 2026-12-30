// Only the isolated, CPU-only DOM harness needs Node's VM module flag.
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('touch input and replay in the emitted offline host',()=>{
  const env={...process.env};
  delete env.NODE_TEST_CONTEXT;
  execFileSync(process.execPath,['--experimental-vm-modules','tests/multitouch.mjs'],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),env,
    stdio:['ignore','inherit','inherit']
  });
});
