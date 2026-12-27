import {launch} from '../../../src/chrome.mjs'
import {checkOnly,defaultRead} from '../../../src/compile.mjs'
import {library} from '../../../src/matter.mjs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const b=await launch({width:1280,height:800,developer:false})
try{
 const p=await b.page(pathToFileURL(resolve('dist/atlas.html')).href+'?manual=1')
 await p.ready()
 const ev=p.ev
 for(let t=0;t<40&&!await ev('!!document.querySelector(".live")');t++)await b.wait(50)
 const report={adapter:await ev('wl.renderer.device.adapterInfo.architecture'),profiles:{},experiments:{}}
 const step=(n=1)=>ev('wl.step('+n+');wl.io.read()')
 const click=s=>ev('document.querySelector('+JSON.stringify(s)+').click()')
 const select=async id=>{await click('[data-id="'+id+'"]');return step()}
 const input=(k,v,event='input')=>ev('(()=>{const x=document.getElementById('+JSON.stringify(k)+');x.value='+JSON.stringify(v)+';x.dispatchEvent(new Event("'+event+'"))})()')
 const snap=async name=>{await ev('wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()');await b.wait(160);await p.shot('evidence/'+name+'.png')}
 const apply=async s=>{await input('phrase',s);await ev('document.getElementById("ask").requestSubmit()');return step()}
 const checkExport=async()=>{
   await click('#export')
   const src=await ev('document.getElementById("result").textContent')
   const name=resolve('examples/atlas-export.wl')
   const d=checkOnly(name,{readFile:path=>path===name?src+'\non view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}\n':defaultRead(path)})
   assert(!d.errors.length,src+'\n'+d.render());await click('#close')
   return src
 }
 await step();await snap('atlas')
 assert.equal(await ev('document.querySelectorAll("[data-id]").length'),60)
 const sample=()=>ev(`(async()=>{
   const canvas=document.getElementById('gpu'),w=canvas.width,h=canvas.height
   const d=await wl.pixels(0)
   let r=0,g=0,b=0,lum=0,l2=0,count=0,hot=0,peak=0
   for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2)if((x-w*.5)**2+(y-h*.46)**2<(h*.214)**2){
     const j=4*(y*w+x),l=.2126*d[j]+.7152*d[j+1]+.0722*d[j+2]
     r+=d[j];g+=d[j+1];b+=d[j+2];lum+=l;l2+=l*l;count++
     if(l>226)hot++
     peak=Math.max(peak,l)
   }
   return {rgb:[r,g,b].map(x=>+(x/count).toFixed(3)),sd:+Math.sqrt(l2/count-(lum/count)**2).toFixed(3),peak:+peak.toFixed(2),hot:+(hot/count).toFixed(5)}
 })()`)
 for(const m of library){
   const o=await select(m.id)
   assert(Math.abs(o.properties[0]-m.density)<.01,m.id)
   const stats=await sample()
   assert(stats.sd>0.25,m.id+' '+JSON.stringify(stats))
   report.profiles[m.id]=stats
   if(['Pi','Gl','Ck','Ct','Ma','Ln','Rb'].includes(m.id))await snap(({Pi:'pine',Gl:'glass',Ck:'bark',Ct:'leaf',Ma:'marble',Ln:'linen',Rb:'rubber'})[m.id])
   if(m.medium)await checkExport()
 }
 assert.equal(new Set(Object.values(report.profiles).map(s=>s.rgb.join(','))).size,60)
 report.woodLightSweep={}
 for(const m of library.filter(x=>x.family==='wood'||x.id==='Ck')){
   await select(m.id)
   const measurements=[]
   for(const angle of [0,1.55,-2.6,-.97]){
     await ev('wl.io.write({lightingAngle:'+angle+'})');await step()
     const image=await sample()
     measurements.push({angle,...image})
     assert(image.hot<.04,JSON.stringify({id:m.id,angle,image}))
   }
   report.woodLightSweep[m.id]=measurements
 }
 await ev('wl.io.write({lightingAngle:0})')
 const x=report.experiments
 await select('Pi')
 x.dry=await sample()
 await input('s-wet',.87);await step()
 x.absorbed=await sample()
 assert(x.absorbed.rgb[0]<x.dry.rgb[0])
 await input('s-film',.92);await step()
 x.liquid=await sample()
 assert(x.liquid.peak>x.absorbed.peak)
 await select('Pi')
 await click('#rainfall');x.rain=(await step(180)).moisture
 await click('#rainfall');x.drying=(await step(120)).moisture
 assert(x.rain[0]>.6&&x.rain[1]>.4&&x.drying[1]<x.drying[0]&&x.drying[0]<x.rain[0])
 await input('s-ratio',.48);await step()
 x.mixedSource=await checkExport()
 assert(x.mixedSource.includes('blendLayers'))
 await snap('mixture')
 await click('#baseline');await step()
 const raw=await sample()
 assert(Math.abs(raw.rgb[0]-x.dry.rgb[0])<.5)
 await click('#baseline')
 await apply('轻微氧化的拉丝铜')
 await click('#rainfall');await click('#aging')
 const before=await step(1);const aged=await step(200)
 assert(aged.moisture[2]>before.moisture[2]+.15)
 assert(aged.mass<before.mass)
 x.oxidation={start:before.moisture,end:aged.moisture}
 await snap('oxidation')
 x.agedSource=await checkExport()
 await click('[data-tab=explain]');await snap('derivation')
 await apply('松木和铜');assert(!await ev('document.getElementById("message").hidden'))
 await apply('潮湿的胡桃木，水膜10%，粗糙度0.75，纹理间距24毫米')
 assert((await checkExport()).includes('scale:0.024'))
 await click('[data-tab=thermal]')
 for(const m of library){
   await select(m.id);await click('#hot')
   const heat=await step(42)
   assert(heat.conditions.every(Number.isFinite)&&heat.integrity.every(Number.isFinite),m.id)
   await click('#hold')
   await input('s-compression',1.7)
   const loaded=await step(18)
   assert(loaded.integrity[0]>0)
 }
 await select('Wx');await click('#hot');const melt=await step(58)
 assert(melt.conditions[1]>.9)
 await click('#hold');await snap('view-wax')
 await click('#cool');const cool=await step(70);assert.equal(cool.conditions[1],0)
 await select('Pi');await click('#hot');const fire=await step(199)
 assert(fire.conditions[2]>.02)
 await click('#hold');await input('s-compression',1.82)
 const crushed=await step(51);assert(crushed.conditions[3]>.4)
 x.thermal={melt:melt.conditions,cool:cool.conditions,fire:fire.conditions,crushed:crushed.conditions}
 await snap('view-char')
 await click('#clearResponse');await step()
 await click('[data-tab=physics]')
 for(const id of ['Rb','Fe','Fo']){
   const o=await select(id);await click('#drop')
   const traj=await ev(`(()=>{let bounce=0,maxX=-1;for(let i=0;i<240;i++){wl.step(1);const s=wl.io.read();if(s.impacts>0)bounce=Math.max(bounce,s.height);maxX=Math.max(maxX,s.offset)}return {bounce,maxX,impacts:wl.io.read().impacts}})()`)
   x[id]={mass:o.mass,...traj}
   assert(traj.impacts>0)
   if(id==='Rb')await snap('physical')
 }
 assert(x.Rb.bounce>x.Fe.bounce&&x.Fe.mass>x.Rb.mass)
 await click('[data-physics="0"]');await input('phys-density',980)
 const m1=(await step()).mass
 assert.equal(m1,(await select('Cu')).mass)
 await click('[data-physics="1"]')
 await click('[data-tab=look]')
 await select('Cu');await input('s-ratio',.49);await step()
 const initial=await ev('wl.state("main.angle")')
 await p.mouse('mousePressed',640,380,{button:'left',buttons:1,clickCount:1})
 await p.mouse('mouseMoved',746,375,{button:'left',buttons:1})
 await p.mouse('mouseReleased',746,375,{button:'left',clickCount:1})
 await step()
 assert(Math.abs((await ev('wl.state("main.angle")'))-initial)>.2)
 await click('#center');await step()
 await click('#spin')
 const bench=await ev(`(async()=>{
    const w=document.getElementById("gpu"), timings=[]
    let frames=0;await wl.renderer.device.queue.onSubmittedWorkDone()
    for(let batch=0;batch<7;batch++){
      const t=performance.now()
      for(let i=0;i<20;i++){wl.step(1);if(wl.frame(0))frames++}
      await wl.renderer.device.queue.onSubmittedWorkDone()
      timings.push((performance.now()-t)/20)
    }
    return {frames,width:w.width,height:w.height,triangleCount:wl.stats().triangles,batchFrames:20,msPerFrame:timings}
 })()`)
 assert.equal(bench.frames,140)
 report.benchmark=bench
 await p.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
 await b.wait(220);await select('Wa');await snap('atlas-mobile')
 await click('[data-open=table]');await snap('atlas-table-mobile')
 assert(await ev('document.getElementById("table").offsetWidth>0'))
 await select('Cu')
 assert.equal(await ev('document.getElementById("table").offsetWidth'),0)
 report.errors=[...p.errors(),...await ev('wl.renderer.errors')]
 assert(!await ev('wl.trap'))
 assert.deepEqual(report.errors,[])
 writeFileSync('evidence/atlas-review.json',JSON.stringify(report,null,2))
 console.log('60 renders, all distinct. ',JSON.stringify({bench,x}))
}finally{await b.close()}
