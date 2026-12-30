import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function run(file,flags=[]){
  const env={...process.env};
  delete env.NODE_TEST_CONTEXT;
  execFileSync(process.execPath,[...flags,'tests/optimization-24h/device-startup/'+file],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),env,stdio:['ignore','inherit','inherit']
  });
}
test('the live offline host only publishes the device that completed startup',()=>{
  run('live.mjs',['--experimental-vm-modules','--unhandled-rejections=strict']);
});
test('historical device loss observations identify first-frame submission and completion',()=>{
  run('audit.mjs');
});
