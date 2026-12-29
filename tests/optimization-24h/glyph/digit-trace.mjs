// Independent instrumented build. Track whether a speculative pair was
// used, how often buffers came back and actual worker work per numeric edit.
import assert from 'node:assert/strict';
import {costTrace} from './cost-trace.mjs';
export function measureDigits(s,id){
  if(id==='base'){
    const old=costTrace(s,id);
    const mark='worker.postMessage(job,[job.mask.buffer]);';
    assert.equal(old.split(mark).length,2);
    const message='!!data.raw,!!data.reverse]';
    assert.equal(old.split(message).length,2);
    return old.replace(message,'false,false,field.byteLength+out.points.byteLength+out.profile.byteLength+out.grid.byteLength]')
      .replace('={idle:[],worker:[]};','={idle:[],worker:[],storage:[]};')
      .replace(mark,'globalThis.__glyphCost.storage.push([0,job.mask.byteLength]);'+mark);
  }
  const change=(old,value)=>{
    assert.equal(s.split(old).length,2,old);
    s=s.replace(old,()=>value);
  };
  const type=s.includes('if(to||!origin||plan.basis')?'!!ink.plan?.basis&&!ink.plan.key':'!!ink.plan?.basis';
  const col='globalThis.__glyphCost';
  change('export function inkLookahead(',col+'={idle:[],worker:[],map:[],storage:[]};\nexport function inkLookahead(');
  change('try{prepare(guess);}catch{stop();}',
    'const __t=performance.now();try{prepare(guess);}catch{stop();}'+col+'.idle.push(performance.now()-__t);');
  change('self.onmessage=({data})=>{','self.onmessage=({data})=>{const __t=performance.now();');
  change('expand(field,out.grid,side,aspect);','expand(field,out.grid,side,aspect);const __expanded=performance.now();');
  change('self.postMessage({key,out,field',
    'self.postMessage({timing:[__expanded-__t,performance.now()-__expanded,!!data.reverse,!!out.back,transfer.reduce((n,b)=>n+b.byteLength,0)],key,out,field');
  change('worker.onmessage=e=>{','worker.onmessage=e=>{if(e.data)'+col+'.worker.push(e.data.timing);');
  change('worker.postMessage(job,transfer);',col+
    '.storage.push([job.scratch?.byteLength??0,transfer.reduce((n,s)=>n+s.byteLength,0)]);worker.postMessage(job,transfer);');
  change('const map=checkedMap(ink,afterText,aspect)??matchInk(',
    'const __t=performance.now(),__try=checkedMap(ink,afterText,aspect); const map=__try??matchInk(');
  change('origin=ink.points;order=map;',col+
    '.map.push([text,afterText,!!ink.plan,'+type+',!!__try,performance.now()-__t]);origin=ink.points;order=map;');
  return s;
}
