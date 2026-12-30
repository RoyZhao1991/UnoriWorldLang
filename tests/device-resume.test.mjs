import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function run(file){
  const env={...process.env};
  delete env.NODE_TEST_CONTEXT;
  execFileSync(process.execPath,['--experimental-vm-modules','--unhandled-rejections=strict',
    'tests/optimization-24h/device-resume/'+file],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),env,stdio:['ignore','inherit','inherit']
  });
}
test('only the current device can publish a renderer or surface a recovery failure',()=>run('live.mjs'));
test('device replacement preserves queued inputs and rejects obsolete CPU readbacks',()=>run('playback.mjs'));
test('device and scene changes retire captures while paused input preserves fractional time',()=>run('capture.mjs'));
test('historical browser observations distinguish device, canvas and memory ownership',()=>run('audit.mjs'));
