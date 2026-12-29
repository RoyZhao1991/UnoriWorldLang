import {hit,quant,evidence} from './physical.mjs';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const report=[];
for(const w of [1920,3840]){
 const {header,runs}=evidence('relief-cold/samples-opaque-'+w);
 const offsets=evidence('mesh-relief/interpolation-'+w).result.traces.center.map(x=>x.slice(6,8));
 const frame=runs.world.frames[0],control=frame.state.uniform;
 for(const engine of ['world','three','babylon']){
   const rows=runs[engine].frames;
   assert.deepEqual(rows.map(v=>v.i),[2,34]);
   assert.deepEqual(rows[0].native,rows[1].native);
 }
 assert.deepEqual(runs.babylon.frames[0].native,runs.three.frames[0].native);
 let maxDistanceError=0,maxDepthError=0;
 const stat={w,covered:0,sky:0,misclassified:0,channels:0,
  world:{closest:0,lower:0,upper:0,outside:0},peers:{closest:0,lower:0,upper:0,outside:0},differences:[]};
 const records=[];
 for(let j=0;j<3;j++)for(let i=0;i<3;i++){
   const x=header.x+i-1,y=header.y+j-1;
   const entries=hit(w,x,y,offsets,control);
   for(const [s,row]of entries.entries()){
     const at=4*(j*3+i)+s;
     const a=runs.world.frames[0].native[at],b=runs.three.frames[0].native[at];
     assert.deepEqual(a.slice(3),b.slice(3));
     if(!!row!==(a[4]>0)){stat.misclassified++;continue;}
     if(!row){stat.sky++;continue;}
     stat.covered++;
     const zError=row.z-(a[5]+a[6]),depthError=row.depth-a[4];
     maxDistanceError=Math.max(maxDistanceError,Math.abs(zError));
     maxDepthError=Math.max(maxDepthError,Math.abs(depthError));
     const values=[];
     for(let c=0;c<3;c++){
       const ideal=row.rgb[c],q=quant(ideal,c===2?5:6);
       const point={x,y,s,c,ideal,step:q.step,nearest:q.nearest,world:a[c],peers:b[c],
         offsetInULP:(ideal-q.nearest)/q.step};
       values.push(point);
       if(a[c]!==b[c])stat.differences.push(point);
       stat.channels++;
       for(const [name,sample]of [['world',a[c]],['peers',b[c]]]){
         const measure=stat[name];
         measure.closest+=+(sample===q.nearest);
         measure.lower+=+(sample===q.lo);
         measure.upper+=+(sample===q.hi);
         measure.outside+=+(sample!==q.lo&&sample!==q.hi);
       }
     }
     records.push({x,y,s,zError,depthError,id:row.id,tri:row.tri,values});
   }
 }
 stat.maxDistanceError=maxDistanceError;stat.maxDepthError=maxDepthError;
 report.push({stat,control,records});
 console.log(JSON.stringify(stat));
}
writeFileSync('all-samples.json',JSON.stringify(report,null,2)+'\n');
