// Inspection only. The stock player handles every input, frame, load and
// switch. This file is appended only to test pages, never to authored builds.
export async function inspect(role){
  const report={role,size:[],control:[],leased:[],errors:[],events:[],timings:[],loss:[]};
  function mark(stage){
    report.stage=stage;
    document.getElementById('report').textContent=JSON.stringify(report);
    document.body.dataset.stage=stage;
  }
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const wait=async f=>{
    const until=performance.now()+50000;
    while(!f()){
      if(document.getElementById('boot')?.className==='err')throw Error(document.getElementById('boot').textContent);
      if(performance.now()>until)throw Error('Timed out while '+report.stage);
      await new Promise(ok=>setTimeout(ok,20));
    }
  };
  async function digest(x){
    const bytes=await crypto.subtle.digest('SHA-256',x);
    return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
  }
  try{
    mark('startup');
    await wait(()=>window.wl?.ready);
    const w=window.wl,linked=role==='linked';
    report.visibility={hidden:document.hidden,state:document.visibilityState};
    const [width,height]=report.size=new URLSearchParams(location.search).get('size').split('x').map(Number);
    const canvas=()=>document.getElementById('gpu');
    const active=()=>w.scenes?.report();
    const finish=async()=>{
      await w.renderer.device.queue.onSubmittedWorkDone();
      await w.scenes?.settled();
      check(!w.trap&&w.renderer.alive,'Renderer unavailable '+w.trap);
      check(!w.renderer.errors.length,'WebGPU errors');
      if(linked)check(!active().device.errorCount,'Uncaptured device error');
    };
    const initial=w.renderer.device;
    check(!!w.scenes===linked,'Unexpected link mode');
    report.cold={navigationMs:w.navigationMs,playerMs:w.firstFrameMs,stages:w.load};
    report.hardware=w.renderer.info;
    if(linked)report.initialPages=active().pages;
    report.hooks=Object.keys(w.scenes??{});
    let tick=0;
    function input(code){
      for(const name of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(name,{code,cancelable:true}));
      w.step(1);tick++;
    }
    async function sample(at,series){
      mark(series+'-'+at);
      const c=canvas();
      check(c.width===width&&c.height===height,'Viewport changed');
      check(at>=tick,'Nonmonotonic control');
      w.step(at-tick);tick=at;
      w.frame(0);
      const rgba=await w.pixels(0),hdr=await w.renderer.readRadiance();
      await finish();
      const p=w.prog,[a,b]=p.meta.stateRange;
      check(rgba.length===4*width*height&&hdr.bytes.length===width*height*(hdr.format==='rgba16float'?8:4),'Readback size');
      check(hdr.bytes.some(x=>x!==0),'Empty HDR');
      const hud=document.querySelector('#hud text')?.textContent;
      check(hud,'Missing HUD text');
      const row={program:p.meta.title,step:at,series,format:hdr.format,hud,
        instances:p.i32[p.meta.layout.n_dyn.addr>>2],state:await digest(new Uint8Array(p.mem.buffer,a,b-a)),
        rgba:await digest(rgba),hdr:await digest(hdr.bytes)};
      report[linked?'leased':'control'].push(row);
    }
    const switchTo=async(id,code)=>{
      const old=w.renderer,previous=w.prog,visible=canvas();
      const lookup=k=>performance.getEntriesByName('wl-'+k+'-'+id).at(-1)?.startTime;
      mark('request-'+id+'-'+document.visibilityState);
      const timer=setTimeout(()=>{
        const {current,staging,waitingFor}=active();
        report.delayed={id,current,staging,waitingFor,hidden:document.hidden};
        mark('delayed-'+id+'-'+(waitingFor??'driver'));
      },3000);
      const t=performance.now();
      try{input(code);await w.scenes.settled();}finally{clearTimeout(timer);}
      const d=active();
      check(d.current===id&&w.io.read().route===-1,'Wrong target or repeated trigger');
      check(initial===w.renderer.device&&w.renderer!==old&&!old.alive,'Device or owner mismatch');
      check(visible!==canvas()&&previous.mem!==w.prog.mem,'Shared mutable state');
      check(d.device.scenes===1&&d.device.created===3&&d.device.retiring===0,'Unretired scene');
      const staged=lookup('staged')-t,published=lookup('published')-t;
      check(staged>=0&&published>=staged,'Missing submission marker');
      check(w.frame(0),'Missing first visible redraw');
      const submitted=performance.now()-t;
      await finish();
      report.timings.push({id,stagedMs:staged,publishedMs:published,visibleSubmitMs:submitted,completedMs:performance.now()-t});
      report.events.push(d);
      tick=0;
    };
    if(role!=='guest'){
      for(const t of [0,2,6])await sample(t,'root');
      const p=w.prog,r=w.renderer,c=canvas(),before=active();
      const start=performance.now();
      input('Digit2');
      await w.scenes?.settled();
      if(linked){
        report.refusedMs=performance.now()-start;
        const after=active();
        check(after.current===0&&after.lastError?.code==='WORLD_BUDGET'&&after.rejected===1,'Expected world budget rejection');
        check(w.prog===p&&w.renderer===r&&canvas()===c&&r.alive,'Rejected switch modified active scene');
        check(before.device.bytes===after.device.bytes&&before.device.refs===after.device.refs&&after.device.scenes===1,'Rejection leaked resources');
        report.events.push(after);
      }
      for(const t of [7,9])await sample(t,'root');
      if(linked){
        check(active().rejected===1,'Repeated a refused request');
        await switchTo(1,'Digit1');
      }
    }
    if(role!=='root'){
      for(const t of [0,2,6,13])await sample(t,'guest');
    }
    if(linked){
      await switchTo(0,'Digit0');
      for(const t of [0,2])await sample(t,'return');
      const old=w.renderer,prev=w.recovered,mem=w.prog.mem;
      const t=performance.now();
      old.device.destroy();
      await wait(()=>w.recovered>prev);
      check(w.prog.mem===mem&&!old.alive&&w.renderer.device!==initial,'Bad device recovery');
      check(active().current===0&&active().device.created===3&&active().device.hits===0,'Used invalidated handle');
      report.recoveryMs=performance.now()-t;
      for(const k of [2,6])await sample(k,'recovered');
      report.loss.push(active());
      report.pair=report.events.at(-1).device;
      report.leave=active().device;
    }
    mark('pass');
  }catch(e){report.errors.push({message:String(e?.message??e),details:e?.details,code:e?.code});mark('fail');}
}
