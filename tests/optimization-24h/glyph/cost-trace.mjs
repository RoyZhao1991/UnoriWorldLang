// Main-page setup and Worker work are recorded separately, in their own
// monotonic clocks. No log payload is written to the timed builds.
import assert from 'node:assert/strict';
export function costTrace(s,id){
  function change(old,value){
    assert.equal(s.split(old).length,2,old);
    s=s.replace(old,()=>value);
  }
  const vars='globalThis.__glyphCost';
  change('export function inkLookahead(',vars+'={idle:[],worker:[]};\nexport function inkLookahead(');
  change('try{prepare(guess);}catch{stop();}',
    'const __t=performance.now();try{prepare(guess);}catch{stop();}'+vars+'.idle.push(performance.now()-__t);');
  change('self.onmessage=({data})=>{\n      const {key,mask,w,h,width,height,count,side,ink',
    'self.onmessage=({data})=>{\n      const __t=performance.now();\n      const {key,mask,w,h,width,height,count,side,ink');
  const mark=id==='next'?'expand(field,target.grid,side,aspect);':'expand(field,out.grid,side,width/height);';
  change(mark,mark+'const __expanded=performance.now();');
  change('self.postMessage({key,out,field',
    'self.postMessage({timing:[__expanded-__t,performance.now()-__expanded,!!data.raw,!!data.reverse],key,out,field');
  change('worker.onmessage=e=>{inFlight=false;if(!closed)ready=e.data;};',
    'worker.onmessage=e=>{inFlight=false;if(!closed)ready=e.data;if(e.data)'+vars+'.worker.push(e.data.timing);};');
  return s;
}
