// Test the actual HTML loader in a separate VM process, including --release.
// The recording device in this suite does not measure WebGPU performance.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

for(const name of ['compiler','outputs','run','faults','races','stream','preload','images','resource-retry',
  'resource-guard','resource-quota','image-pressure','contacts','carry','font-wait','viewport-retry',
  'attachment-pool','attachments','first-view-quota','admission','published-pipeline','pipeline-policy']){
  test('linked programs / '+name,()=>{
    const path=fileURLToPath(new URL('./scene-routing/'+name+'.test.mjs',import.meta.url));
    const result=spawnSync(process.execPath,['--unhandled-rejections=strict','--experimental-vm-modules',path],
      {encoding:'utf8'});
    assert.ifError(result.error);
    assert.equal(result.status,0,[result.signal,result.stdout,result.stderr].join('\n'));
  });
}
