// The archived static-placement benchmark fingerprinted the entire driver.
// Reconstruct that fingerprint from the current driver with exactly one
// report-only addition removed. All compiled artifacts are checked unmodified.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export function archivedDriver(current){
  const src=readFileSync(new URL('../src/compile.mjs',import.meta.url),'utf8');
  const sha=s=>createHash('sha256').update(s).digest('hex');
  assert.equal(sha(src),current);
  const line='      ...(opt&&wgsl.rayUnlit?{rayUnlit:true}:{}),\n';
  assert.equal(src.split(line).length,2);
  return sha(src.replace(line,''));
}
