// Run explicitly with node tests/bench-spatial.mjs. Records observations rather
// than enforcing wall-time thresholds across unrelated machines.
import {createSpatial} from '../runtime/spatial.js';
import assert from 'node:assert/strict';
const {sample,match,Index}=createSpatial();
const n=1<<20,m=610003;
const mesh={positions:[0,0,0,1,0,0,0,1,0,0,0,1],indices:[0,1,2,1,2,3,0,2,3,0,3,1]};
const ms={};
function time(key,run){const start=performance.now();const result=run();ms[key]=+(performance.now()-start).toFixed(2);return result}
const a=time('surface',()=>sample(mesh,n));
const b=time('wire',()=>sample(mesh,m,'wire'));
const pairs=time('match',()=>match(a,b));
assert.equal(pairs.source.length,n);
assert.ok(pairs.multiplicityA.every(x=>x===1));
assert.ok(pairs.multiplicityB.every(x=>x===1||x===2));
const idx=new Index(8);
time('insert',()=>{for(let j=0;j<100000;j++)idx.set(j,[j%100-50,Math.floor(j/100)%100-50,-1-10*Math.floor(j/10000)],.5)});
time('relocate',()=>{for(let j=0;j<10000;j++)idx.set(j,[j%100-50,Math.floor(j/100)-50,1],.5)});
const visible=time('cull',()=>idx.visible({eye:[0,0,0],look:[0,0,-1],fov:Math.PI/2,aspect:1,range:25}));
assert.equal(visible.length,23**2+43**2);
console.log(JSON.stringify({node:process.version,arch:process.arch,platform:process.platform,source:n,target:m,
  outputBytes:Object.values(pairs).reduce((n,a)=>n+a.byteLength,0),objects:idx.items.size,moved:10000,visible:visible.length,ms},null,2));
