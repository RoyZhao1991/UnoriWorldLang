import assert from 'node:assert/strict';
import {build,launch,page,environment,save} from './tools.mjs';
import {execFileSync} from 'node:child_process';
const activity=()=>{
  const rows=execFileSync('ps',['-A','-o','pcpu=,comm='],{encoding:'utf8'}).trim().split('\n')
    .map(line=>line.trim().match(/^([0-9.]+) (.+)$/)).filter(Boolean);
  const cpu=rows.filter(r=>+r[1]>=5).map(r=>({pct:+r[1],process:/\bnode\b/.test(r[2])?'node':/WindowServer/.test(r[2])?'WindowServer':/Google Chrome/.test(r[2])?'Chrome':'other'}))
    .sort((a,b)=>b.pct-a.pct);
  return {utc:new Date().toISOString(),cpu};
};
const prefix=process.argv[2];
const steps=1300;
const {pages,meta}=await build();
function clock(steps){
  const run=async()=>{
    const raf=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    while(!window.wl?.ready)await raf();
    const {renderer:r}=wl;
    const start=performance.now();
    const rows=[],outputs=[],pending=[],switches=[];
    let stamp=await raf(),last=wl.io.imprint('figure');
    const first={text:last.text,reads:last.reads,hits:last.prefetched,source:last.value};
    for(let i=1;i<=steps;i++){
      const t=performance.now();
      if(wl.step(1))throw Error('unexpected async simulation');
      const drawn=wl.frame(0);
      const submit=performance.now();
      const row=[i,submit-t,0,0,0,drawn?1:0];
      pending.push(r.device.queue.onSubmittedWorkDone().then(()=>row[2]=performance.now()-t));
      const {outputs:state}=wl.io.state();
      const ink=wl.io.imprint('figure');
      if(state.beat!==i||state.fault||state.status||state.degree.toString()!==ink.text||
         ink.status!==1||wl.trap||wl.lost||r.errors.length)
        throw Error('Invalid frame '+i);
      if(ink.reads!==last.reads){
        if(ink.reads!==last.reads+1||document.querySelector('[data-id=reading] [data-run=value]').textContent!==ink.text)
          throw Error('Invalid text change '+i);
        switches.push({step:i,text:ink.text,cache:ink.cacheHits>last.cacheHits,ready:ink.prefetched>last.prefetched,
          state:wl.hash(),transitions:ink.transitions,progress:ink.progress,draw:wl.stats()});
      }
      // Keep every published value for state equivalence. Compression is
      // outside the measured browser loop. No hashes or readbacks per frame.
      outputs.push(Object.values(state));
      last=ink;
      const next=await raf();
      row[3]=next-stamp;
      row[4]=performance.now()-t;
      rows.push(row);
      stamp=next;
    }
    await Promise.all(pending);
    return {start,end:performance.now(),first,rows,switches,outputs,fields:Object.keys(wl.io.state().outputs),
      finalState:wl.hash(),issues:wl.io.diagnose(),errors:r.errors};
  };
  window.glyphRun=run();
}
for(let round=0;round<Number(process.env.WL_ROUNDS??4);round++){
  for(const width of round%2?[3840,1920]:[1920,3840]){
    const ids=(round%2===Number(width===3840))?['base','next']:['next','base'];
    for(const id of ids){
      const utc=new Date().toISOString(),loadBefore=activity();
      const before=performance.now();
      const b=await launch({width,height:width*9/16,developer:false});
      try{
        const launchMs=performance.now()-before;
        const p=await page(b,pages[id],'('+clock+')('+steps+')');
        const data=await p.ev('glyphRun',100000);
        const heap=await p.cdp('Runtime.getHeapUsage');
        const info=await environment(p,width);
        assert.deepEqual(p.errors(),[]);
        assert.deepEqual(data.issues,[]);
        assert.deepEqual(data.errors,[]);
        assert.equal(data.rows.length,steps);
        assert.equal(data.first.reads,1);
        assert.ok(data.switches.length>=27);
        assert.ok(data.rows.every(row=>row[1]>0&&row[2]>=row[1]&&row[3]>0));
        const report={utc,round,width,id,launchMs,meta,info,heap,loadBefore,loadAfter:activity(),...data};
        save(prefix+'-'+round+'-'+width+'-'+id+'.json.gz',report);
        const cpu=data.switches.map(s=>data.rows[s.step-1][1]);
        const p50=cpu.slice().sort((a,b)=>a-b)[Math.floor(cpu.length/2)];
        console.log(utc,round,width,id,'cold',info.navigationMs.toFixed(1),'duration',Math.round(data.end-data.start),
          'changes',cpu.length,'prepared',data.switches.filter(s=>s.ready).length,
          'first',cpu[0].toFixed(1),'p50',p50.toFixed(1),'max',Math.max(...cpu).toFixed(1));
      }finally{await b.close();}
    }
  }
}
