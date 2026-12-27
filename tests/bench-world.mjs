// Physical adapter and software reference. Repeat on other computers and
// provide prior reports as command line arguments to compare visual fingerprints.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {launch,diff,stats} from './browser.mjs';
import {build} from './util.mjs';
import {webPage} from '../src/web.mjs';
const scene=`
use s from "std/stock"
use shade from "std/shading"
universe {adaptive:false,inspect:true,pauseKey:"Space"}
storage pos:[vec4;2048]
storage cells:[i32;2048]
compute initial(i) start -> cells {return (i*37)%2048}
compute advect(i) tick -> cells {return (cells[i]+17)%2048}
compute placePoint(i) tick -> pos {
 let p=cells[i]
 return vec4((f32(p%64)-31.5)*0.078,(f32(p/64)-15.5)*0.078,sin(f32(p)*0.02)*0.2,1.0)
}
cloud {count:2048,positions:"pos",radius:1.5,color:[0.25,0.8,1.5,0.66]}
cinema {contrast:1.05,exposure:-0.3,taa:0.2}
material Tile {surface(q){
 let h=shade.grid(q.world.xy*6.0,vec2(0.09),shade.project(q,vec3(6.0,0.0,0.0),vec3(0.0,6.0,0.0)))
 return Surface{normal:q.normal,albedo:#7d5c97,glow:vec3(0.35*h)}
}}
world {place s.Block with Tile at Transform{pos:vec3(0.0,0.0,-0.8),scale:vec3(2.0,1.42,0.1)}}
sky(_d){return #061028}
`;
const dir=mkdtempSync(join(tmpdir(),'world-compare-'));
const file=join(dir,'test.html');
const W=256,H=144,report={version:1,width:W,height:H,platform:process.platform,arch:process.arch,runs:[],comparisons:[]};
function reduce(buf){
  const out=new Uint8Array(16*9*3);
  for(let y=0;y<9;y++)for(let x=0;x<16;x++)for(let c=0;c<3;c++){
    let sum=0;for(let j=0;j<16;j++)for(let i=0;i<16;i++)sum+=buf[4*((y*16+j)*W+x*16+i)+c];
    out[(y*16+x)*3+c]=Math.round(sum/256);
  }
  return Buffer.from(out);
}
try{
  const program=build(scene,{portable:true});
  writeFileSync(file,webPage(program));
  let ref;
  for(const software of [false,true]){
    const b=await launch({developer:false,width:W,height:H,software});
    try{
      const p=await b.page(pathToFileURL(file).href+'?manual=1&size='+W+'x'+H);
      await p.ready(45000);
      const frames=await p.ev(`(async()=>{
        const w=wl.world, device=wl.renderer.device, rows=[];
        for(let i=0;i<18;i++){
          const t=performance.now();wl.step(1);wl.frame(0);await device.queue.onSubmittedWorkDone();
          if(i>=3)rows.push(+(performance.now()-t).toFixed(2));
        }
        const snapshot=await w.snapshot();
        wl.step(8);
        const a=await w.compute.read('cells');
        w.restore(snapshot);
        wl.step(8);
        const b=await w.compute.read('cells');
        return {replay:a.every((v,i)=>v===b[i]&&v===(i*37+26*17)%2048),adapter:w.metrics().adapter,
          bytes:w.metrics().gpuKnownBytes,rows,errors:wl.renderer.errors};
      })()`,90000);
      await p.settle();
      const img=await p.pixels();
      const errors=[...p.errors(),...frames.errors,...await p.ev('wl.renderer.errors')];
      assert.deepEqual(errors,[]);assert.ok(frames.replay);assert.ok(stats(img).std>5);
      const sorted=[...frames.rows].sort((a,b)=>a-b);
      report.runs.push({...frames,medianMs:sorted[7],p95Ms:sorted[14],visual:stats(img),rgb16x9:reduce(img).toString('base64')});
      if(!ref)ref=img;
      else {report.softwareDiff=diff(ref,img);assert.ok(report.softwareDiff.meanAbs<12);}
    }finally{await b.close();}
  }
  for(const path of process.argv.slice(2)){
    const other=JSON.parse(readFileSync(path,'utf8'));
    assert.equal(other.version,report.version);
    const a=Buffer.from(report.runs[0].rgb16x9,'base64'),b=Buffer.from(other.runs[0].rgb16x9,'base64');
    assert.equal(a.length,b.length);
    const error=a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length;
    report.comparisons.push({other:other.runs[0].adapter,error,relativeTime:report.runs[0].medianMs/other.runs[0].medianMs});
    assert.ok(error<8,'mean 16×9 visual fingerprint deviation exceeds tolerance');
  }
  console.log(JSON.stringify(report,null,2));
}finally{rmSync(dir,{recursive:true,force:true});}
