import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ROOT} from '../util.mjs';
import {pages} from '../orbit-edit/package.mjs';
import {cpu,sequence,reference,check,here} from '../orbit-edit/common.mjs';

const read=key=>JSON.parse(readFileSync(join(ROOT,'evidence/orbit-edit/first',key+'.json')));
assert.ok(process.argv.includes('--first'));
assert.deepEqual(await cpu(),read('cpu'));
for(const [name,dir,keys] of [
  ['base','base',['','KeyR','KeyT','Space','KeyL','Space','ArrowLeft']],
  ['gate','first',sequence]
]){
  const inputs=pages(join(here,dir));
  const data=read(name);
  assert.deepEqual([data.width,data.height,data.keys],[1280,720,keys]);
  for(const id of ['world','three']){
    const pack=data[id],ref=reference();
    assert.equal(pack.page,createHash('sha256').update(inputs[id]).digest('hex'));
    assert.equal(pack.frames.length,keys.length);
    for(const [i,f] of pack.frames.entries()){
      assert.equal(f.samples,4);assert.deepEqual(f.errors,[]);
      assert.ok(f.peak>1&&Number.isFinite(f.peak));
      assert.equal(f.coverage,1280*720);
      assert.equal(f.hdrFormat,'rg11b10ufloat');assert.equal(f.canvasFormat,'bgra8unorm');
      for(const channel of ['hdr','rgba']){
        assert.match(f[channel],/^[a-f0-9]{64}$/);
        assert.equal(f[channel],data.world.frames[i][channel]);
      }
      assert.equal(f.peak,data.world.frames[i].peak);
      if(name==='base'){assert.deepEqual(f.state,data.world.frames[i].state);continue;}
      check(f.state,ref(keys[i]));
      const [,,,,live,,k,fifth,theta]=f.state;
      for(const token of [fifth?'五次':'三次',live?'运行':'暂停','k='+k.toFixed(3),'θ='+theta.toFixed(3),'M','↑↓','空格','0'])
        assert.ok(f.text.replaceAll(' ','').includes(token));
      assert.ok(f.boxes.length>0);
      for(const [x,y,w,h] of f.boxes)assert.ok(w>0&&h>0&&x>=0&&y>=0&&x+w<=1280&&y+h<=720);
    }
  }
  console.log('verified original packages and frame records',dir,keys.length);
}
