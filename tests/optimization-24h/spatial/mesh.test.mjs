import assert from 'node:assert/strict';
import test from 'node:test';
import {finish} from '../../../src/mesh.mjs';

test('repeated authored corners keep separate UV charts, signed zero and tiny normals',()=>{
  const mesh={
    pos:[0,0,0, 1,0,0, 0,1,0, 4e-6,0,0],
    nrm:[-0,0,Number.MIN_VALUE, 0,0,1, 0,0,1, 0,0,-1],
    uv:[0,0, 1,0, 0,1, 1,1],
    idx:[0,0,1, 0,1,2, 3,1,2, 0,2,1]
  };
  const r=finish(mesh,.25);
  assert.deepEqual(r.weld,[0,1,2,0]);
  assert.deepEqual(r.idx,[0,1,2,3,1,2,0,2,1]);
  assert.deepEqual(r.nrm,[-0,0,1, 0,0,1, 0,0,1, 0,0,-1]);
  assert.deepEqual(r.uv,mesh.uv);
  assert.deepEqual(r.pos,[4e-6,0,0, 1,0,0, 0,1,0, 4e-6,0,0]);
});

test('missing normal still follows the crease and authored neighbours do not',()=>{
  const mesh={
    pos:[0,0,0, 1,0,0, 0,1,0, 0,0,-1],
    nrm:[0,1,0, 0,0,-0, 0,0,1, 0,-1,0],
    uv:Array(8).fill(0),
    idx:[0,1,2, 1,0,3]
  };
  const hard=finish(mesh,0),smooth=finish(mesh,Math.PI);
  assert.deepEqual(hard.weld,[0,1,2,1,3]);
  assert.deepEqual(smooth.weld,[0,1,2,3]);
  assert.deepEqual(smooth.nrm.slice(0,3),[0,1,0]);
  assert.ok(Math.abs(smooth.nrm[4]+Math.SQRT1_2)<1e-15);
  assert.ok(Math.abs(smooth.nrm[5]-Math.SQRT1_2)<1e-15);
});
