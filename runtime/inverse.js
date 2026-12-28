// A live table is derived data. It has one GPU allocation and no
// checkpoint payload. Compare the exact input words immediately before
// each consumer rate, including manual jobs after a restore.
export function liveCompute(create,build){
  return async function start(device,plan,cpu,observe,clockFree){
    const state=new Float32Array(cpu.buffer,cpu.byteOffset,cpu.length);
    const tables=plan.live.map(({name,domain,config,inputs,values},i)=>{
      const buffer=plan.buffers.find(b=>b.name===name);
      const args=values.slice();
      const words=inputs.flatMap(({addr,indices})=>indices.flatMap((slot,j)=>slot===null?[]:[[slot,(addr>>2)+j]]));
      const consumers=plan.jobs.filter(j=>j.inverse?.table===name);
      const rates=new Set(consumers.map(j=>j.rate==='manual'?'manual/'+j.name:j.rate));
      let last=null;
      function update(rate,write){
        if(!rates.has(rate)||last&&words.every(([slot,index])=>Object.is(last[slot],state[index])))return;
        for(const [slot,index] of words){
          const x=state[index];
          if(!Number.isFinite(x))throw RangeError('Non-finite inverse parameter');
          args[slot]=x;
        }
        // Never publish or cache a partially built or invalid table.
        const atlas=build(i,args,domain,config);
        if(atlas.length>buffer.capacity*4)throw RangeError('Inverse table exceeds allocation');
        write(buffer,atlas);
        last=args.slice();
      }
      return update;
    });
    let builds=0;
    for(const table of tables)table('start',(b,atlas)=>{
      state.set(atlas,b.addr/4);builds++;
    });
    const g=await create(device,plan,cpu,observe,clockFree);
    // The base allocator accounts for immutable buffers at full capacity.
    // A deferred table reserves its capacity but has no initial payload.
    for(const {name} of plan.live){
      const b=plan.buffers.find(v=>v.name===name);
      g.stats.uploaded-=(b.capacity-b.count)*b.width*4;
    }
    g.stats.inverseBuilds=builds;
    function upload(b,atlas){
      device.queue.writeBuffer(g.buffer(b.name),0,atlas);
      g.stats.uploaded+=atlas.byteLength;
      g.stats.inverseBuilds++;
    }
    const wrap=(rate,submit)=>(...args)=>{
      const key=rate==='manual'?'manual/'+args[0]:rate;
      for(const table of tables)table(key,upload);
      return submit(...args);
    };
    return {...g,tick:wrap('tick',g.tick),frame:wrap('frame',g.frame),run:wrap('manual',g.run)};
  };
}
