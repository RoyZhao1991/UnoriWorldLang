from pathlib import Path
s=Path('measure.mjs').read_text()
s=s[:s.index('  const trials=[];')]+"""  for(const controls of modes){
    for(const p of duo){p.state.set(p.initial);p.write(controls);}
    for(let i=0;i<1024;i++){
      for(const p of duo){p.w.X.tick();assert.equal(p.status(),0);}
      same(duo);
    }
    console.log(JSON.stringify({label,controls,sha:sha(duo[0].state),counters:duo.map(p=>p.counters()),step:duo[1].info.plan?.forest}));
  }
}
for(const item of workloads())test(item);
"""
Path('preflight.mjs').write_text(s)
