import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function run(name,expected){
  const path=fileURLToPath(new URL('./optimization-24h/device-continuity/'+name+'.mjs',import.meta.url));
  const env={...process.env};
  delete env.NODE_TEST_CONTEXT;
  const result=spawnSync(process.execPath,['--experimental-vm-modules','--unhandled-rejections=strict',path],
    {encoding:'utf8',env});
  assert.ifError(result.error);
  assert.equal(result.status,0,[result.signal,result.stdout,result.stderr].join('\n'));
  assert.equal(result.stdout.trim().split('\n').map(row=>JSON.parse(row)).length,expected);
}
test('device loss retains authored controls and completed checkpoints, reporting unrecoverable history',()=>run('verify',27));
test('scene snapshots are scoped to the publishing package and entry across device loss',()=>run('scenes',6));
