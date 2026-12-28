import {rangeFor,reference} from './reference.mjs';
import {workerData,parentPort} from 'node:worker_threads';
import {createHash} from 'node:crypto';

export const frames=[
  {w:960,times:[0,15,30,60,90,120,180,240,300,360]},
  {w:640,times:[7,42,83,162,223,337]}
].flatMap(({w,times})=>times.map(t=>{
  let seconds=0;
  for(let i=0;i<t;i++)seconds=Math.fround(seconds+Math.fround(1/60));
  return {w,t,seconds,range:rangeFor(w,seconds)};
}));

// Keep only one copy of the numerical reference in memory. Transfer the
// buffers to the comparison thread, never serialize a raw frame to disk.
if(parentPort){
  for(const i of workerData){
    const {w,seconds,range}=frames[i];
    const {rgb,...stats}=reference(w,seconds,range);
    stats.digest=createHash('sha256').update(rgb).digest('hex');
    parentPort.postMessage({i,rgb,stats},[rgb.buffer]);
  }
}
