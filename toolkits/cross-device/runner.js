// Lives inside a fresh frame. Do not read back pixels during the timed phases.
(async function(){
 const {engine:id,width:w,height:h,job,frames:n,runId}=window.__config;
 const send=(kind,value)=>parent.postMessage({kind,value,runId},'*');
 const raf=()=>new Promise(resolve=>requestAnimationFrame(resolve));
 const now=()=>performance.now();
 const names=['phase','yawAngle','swing','lamp','live','speed','drive','slope','residual','status','steps'];
 try{
   let device,draw,state,hdr;
   const letters=job==='letters',world=id==='world';
   if(world){
     while(!window.wl?.ready){if(window.wl?.trap)throw Error(wl.trap);await new Promise(ok=>setTimeout(ok,10))}
     device=wl.renderer.device;
     wl.renderer.gpuSampleInterval=Infinity;
     draw=key=>{
        if(key){const k=wl.prog.meta.keys[key];wl.push('key',k,1);wl.push('key',k,0)}
        if(wl.step(1)||!wl.frame(0)||wl.trap||wl.lost)throw Error(wl.trap||'WorldLang 绘制失败');
     };
     state=()=>letters?['beat','degree','flight'].map(k=>wl.state('main.'+k)):names.map(k=>wl.state('main.'+k));
     wl.frame(0);wl.frame(0);
   }else{
     const scene=await makePeer(w,h),tick=controls();
     ({device,hdr}=scene);
     let data;
     draw=k=>scene.draw(data=tick(k));state=()=>[...data,...scene.motion];
   }
   const q=device.queue,canvas=document.querySelector('canvas');
   await q.onSubmittedWorkDone();
   const info=device.adapterInfo??{};
   if(info.isFallbackAdapter)throw Error('检测到软件适配器，不能用于硬件性能对照');
   const dimensions=()=>{if(canvas.width!==w||canvas.height!==h||world&&wl.renderScale!==1)throw Error('渲染尺寸或倍率发生变化')};
   dimensions();
   const report={adapter:{vendor:info.vendor,architecture:info.architecture,device:info.device,description:info.description,isFallbackAdapter:info.isFallbackAdapter},format:canvas.getContext('webgpu').getConfiguration().format,readyMs:now()-window.__t0,width:w,height:h};
   const healthy=()=>{
     dimensions();
     const errors=world?wl.renderer.errors:globalThis.errs;
     if(errors?.length)throw Error(String(errors[0]));
     if(document.hidden)throw Error('测试窗口进入后台，请保持前台后重试');
   };
   if(job==='check'){
     const proof=[],values=[],points=n===64?[0,3,9]:[0,1,3,5,9,15];
     for(let i=0;i<16;i++){
       draw(inputKeys[i]);values.push(state());
       if(points.includes(i)){
         const shot=await readOrbit(device,w,h,hdr);
         if(!shot.coverage||shot.hdrFormat!=='rg11b10ufloat'||globalThis.orbitSamples!==4)throw Error('HDR 输出为空或采样规格不符');
         proof.push({i,...shot});globalThis.orbitPixels=null;
       }
     }
     await q.onSubmittedWorkDone();Object.assign(report,{proof,values,samples:orbitSamples});
   }else{
     if(!letters){for(let i=0;i<32;i++)draw(inputKeys[i%16]);await q.onSubmittedWorkDone()}
     const run=async(count,animate)=>{
       let outstanding=0,last=0,previous=letters?state()[1]:null;
       const rows=[],pending=[],changes=[],marks=[];
       for(let i=0;i<count;i++){
         if(animate)await raf();
         const prior=outstanding++;
         const a=now();draw(letters?'':inputKeys[i%16]);const b=now();
         const row=[b-a,0,prior,last?a-last:null];
         const promise=q.onSubmittedWorkDone().then(()=>{row[1]=now()-a;outstanding--});
         last=a;
         if(letters){const degree=wl.state('main.degree');if(degree!==previous){changes.push([i,previous,degree]);previous=degree}}
         if(!animate)await promise;
         else pending.push(promise);
         rows.push(row);
         if((i+1)%16===0)marks.push(state());
         if(letters&&(i+1)%60===0)send('progress',[i+1,count]);
         if(document.hidden)throw Error('窗口进入后台，计时已作废');
       }
       await Promise.all(pending);healthy();return {rows,changes,marks,final:state()};
     };
     if(!letters){
       send('phase','单帧延迟');report.serial=await run(n,false);
       send('phase','持续吞吐');
       const batches=[],batchSize=8;
       for(let i=0;i<n;i+=batchSize){
         const t=now();for(let k=i;k<i+batchSize;k++)draw(inputKeys[k%16]);
         await q.onSubmittedWorkDone();batches.push(now()-t);
       }
       report.throughput={batches,batchSize,final:state()};
     }
     send('phase',letters?'字体与粒子回放':'动画节奏');
     report.paced=await run(letters?1300:n,true);
     if(letters){
       report.glyphs={issues:wl.io.diagnose(),customFonts:[...document.fonts].filter(x=>x.status==='loaded').map(x=>x.family)};
       if(!report.paced.changes.length)throw Error('没有观测到温度读数变化');
     }
   }
   healthy();send('done',report);
 }catch(e){send('error',String(e?.message||e))}
})();
