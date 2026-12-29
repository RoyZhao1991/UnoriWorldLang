import assert from 'node:assert/strict';
export function trace(s,id){
  const change=(from,to)=>{assert.equal(s.split(from).length,2,from);s=s.replace(from,()=>to);};
  const before=(mark,code)=>change(mark,code+'\n'+mark);
  const after=(mark,code)=>change(mark,mark+'\n'+code);
  const global='globalThis.__ink';
  before('export function mountImprintView(stage,prog,ui){',
    global+'={matches:[],reads:[],jobs:[],fields:[],draws:[],bytes:[]};');
  before('const map='+(id==='next'?'checkedMap(ink,afterText,aspect)??':'')+'matchInk(points,ink.points,{beforeText:text,afterText,aspect});',
    'const __t=performance.now();'+(id==='next'?'let __hot=false;':''));
  if(id==='next')change('checkedMap(ink,afterText,aspect)??matchInk(points,ink.points,{beforeText:text,afterText,aspect});',
    '(checkedMap(ink,afterText,aspect)??matchInk(points,ink.points,{beforeText:text,afterText,aspect}));__hot=!!ink.plan&&map===ink.plan.map;');
  before('text=afterText;start=now;last=now;',global+'.matches.push([text,afterText,performance.now()-__t,'+(id==='next'?'__hot':'false')+']);');
  before('const ink=sample(el,b.count,b.field||b.profile?inkProfile:null,','const __a=performance.now();');
  before('      publishField(s,ink);','const __b=performance.now();');
  after('      publishField(s,ink);',global+'.reads.push([b.name,el.textContent,__b-__a,performance.now()-__b,!!ink.cached,!!ink.preparedField]);');
  before('dev.queue.writeBuffer(fieldBuffer,base*16+span.first*4,span.data,span.first,span.length);','const __u=performance.now();');
  after('dev.queue.writeBuffer(fieldBuffer,base*16+span.first*4,span.data,span.first,span.length);',
    global+'.fields.push([performance.now()-__u,span.length*4]);');
  before('worker.postMessage(job,','const __job={start:performance.now(),cached:!!job.raw};'+global+'.jobs.push(__job);');
  after('worker.onmessage=e=>{inFlight=false;if(!closed)ready=e.data;};',
    'const __receive=worker.onmessage;worker.onmessage=e=>{const a='+global+'.jobs.at(-1);a.end=performance.now();a.bytes=["points","profile","grid"].reduce((s,n)=>s+(e.data?.out?.[n]?.byteLength||0),0)+(e.data?.field?.byteLength||0)+(e.data?.plan?.before?.byteLength||0)+(e.data?.plan?.map?.byteLength||0);__receive(e);};');
  if(s.includes('transfer.push(back.buffer)'))
    change('+(e.data?.plan?.map?.byteLength||0);','+(e.data?.plan?.map?.byteLength||0)+(e.data?.reverse?.plan?.map?.byteLength||0);');
  return s;
}
