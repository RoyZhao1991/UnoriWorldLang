// Counts one initial 320x180 frame. Never use these instrumented pages for timings.
// Read each private counter through the linear RGBA16F target while counts are exact.
import assert from 'node:assert/strict';
import {openPages} from './scatter-beam.mjs';
import {linearFrame} from './ray-linear.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {priorBeam,replaceShader} from './mirror-archive.mjs';

const result={};
const probes=[
  ['beams','maskBits','fallback'],
  ['nodeTests','fastBlock','shadowFull'],
  ['marchNodes','marchTriangles','beamNodes'],
];
// Instrument both the embedded material shader and the shared traversal.
// A changed insertion point must fail rather than silently report zero.
function patch(code,at,into){
  assert.ok(code.includes(at),at);
  return code.replace(at,into);
}
function instrument(program,i){
  const page=webPage(replaceShader(program,t=>{
    let s='var<private> probes:vec3f;\n'+patch(t,'return vec4f(sum,1.);','return vec4f(probes,1.);');
    if(i===0)return patch(s,'      // Keep extinction',
      '      probes+=vec3f(1.,f32(countOneBits(blockers.y)),select(0.,1.,blockers.x==0u&&blockers.y!=0u));\n      // Keep extinction');
    if(i===2)return patch(s,'let node=rayScene[j];','probes.z+=1.;let node=rayScene[j];');
    s=patch(s,'let node=rayScene[blockers.','probes.x+=1.;let node=rayScene[blockers.');
    s=patch(s,'if(hit==1u){return','if(hit==1u){probes.y+=1.;return');
    return patch(s,'if(hit==2u){visible=','if(hit==2u){probes.z+=1.;visible=');
  }));
  if(i!==2)return page;
  const nodes=patch(page,'let node=rayScene[k];','probes.x+=1.;let node=rayScene[k];');
  return patch(nodes,'let a=rayAxes(node.a.xyz-p,axis);','probes.y+=1.;let a=rayAxes(node.a.xyz-p,axis);');
}

for(const file of ['examples/lantern/main.wl','acceptance/07/mirror-scatter.wl']){
  const prod=compile(ROOT+'/'+file,{portable:true});
  const row=result[file]={};
  for(const [version,c] of Object.entries({previous:priorBeam(prod),current:prod})){
    const counts=row[version]={};
    const pages=Object.fromEntries(probes.map((_,i)=>['p'+i,instrument(c,i)]));
    await openPages(320,pages,async open=>{
      for(const [i,labels] of probes.entries()){
        const {hdr}=await open('p'+i,async p=>linearFrame(p,[0,0,320,180]));
        for(const [k,label] of labels.entries()){
          const r=hdr.filter((v,j)=>j%3===k).sort((x,y)=>x-y);
          assert.equal(r.length,320*180);
          assert.ok(r.every(x=>Number.isInteger(x)&&x>=0&&x<2048));
          const sum=r.reduce((a,b)=>a+b,0);
          counts[label]={sum,mean:sum/r.length,max:r.at(-1),nonzero:r.filter(v=>v>0).length,
            p95:r[Math.ceil(r.length*.95)-1],p99:r[Math.ceil(r.length*.99)-1]};
        }
      }
    });
  }
  assert.deepEqual(row.previous.beams,row.current.beams);
  assert.ok(row.current.beams.sum>0&&row.current.marchNodes.sum>0);
}
console.log(JSON.stringify(result,null,2));
