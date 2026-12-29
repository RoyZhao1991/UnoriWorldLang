// Instrument the actual asset processor in a disposable compiler. Keep the
// measurements separate from benchmarks. The reference sees the same arrays.
import {cpSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {finish} from '../../../../src/mesh.mjs';
import {example,sha} from '../harness.mjs';
const tmp=mkdtempSync(resolve(tmpdir(),'wl-asset-inventory-'));
const output={utc:new Date(),node:process.version,cases:[]};
try{
  cpSync('authored',tmp,{recursive:true});
  const file=resolve(tmp,'src/mesh.mjs');
  const original=readFileSync(file,'utf8');
  output.source=sha(original);
  const start=original.indexOf('export function finish(');
  const end=original.indexOf('  return out;',start);
  assert.ok(start>0&&end>start);
  writeFileSync(file,original.slice(0,end)+'  globalThis.observe({pos,nrm,uv,idx},crease,out,supplied,!!seen);\n'+original.slice(end));
  const {compile}=await import(pathToFileURL(resolve(tmp,'src/compile.mjs')));
  for(const label of ['skerry','orrery','form-order','syzygy','lattice','equation-field']){
    const program=example(label);
    const digest=createHash('sha256');
    const groups={};
    globalThis.observe=(input,crease,out,supplied,provided)=>{
      const reference=finish(input,crease);
      assert.deepEqual(out,reference);
      for(const k of ['pos','nrm','uv','idx','weld']){
        const bytes=Float64Array.from(out[k]);
        digest.update(k);digest.update(Buffer.from(bytes.buffer));
      }
      const g=groups[supplied?'supplied':provided?'mixed':'general']??={meshes:0,inputVertices:0,inputCorners:0,
        outputCorners:0,outputVertices:0,rejectedTriangles:0,indexRepeatsFloor:0};
      g.meshes++;
      g.inputVertices+=input.pos.length/3;
      g.inputCorners+=input.idx.length;
      g.outputCorners+=out.idx.length;
      g.outputVertices+=out.pos.length/3;
      g.rejectedTriangles+=(input.idx.length-out.idx.length)/3;
      // Each retained corner references an input vertex. The number of
      // distinct referenced indices cannot exceed the input vertex count.
      g.indexRepeatsFloor+=Math.max(0,out.idx.length-input.pos.length/3);
    };
    const c=compile(program.file);
    assert.deepEqual(c.diags.json(),[]);
    output.cases.push({label,source:sha(program.text),digest:digest.digest('hex'),groups});
    console.error(label,Object.values(groups).reduce((n,g)=>n+g.meshes,0),'meshes');
  }
  assert.ok(output.cases.some(x=>x.groups.general&&x.groups.supplied));
  console.log(JSON.stringify(output));
}finally{
  delete globalThis.observe;
  rmSync(tmp,{recursive:true,force:true});
}
