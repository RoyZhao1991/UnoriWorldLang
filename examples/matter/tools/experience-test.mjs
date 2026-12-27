import {launch} from '../../../src/chrome.mjs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const b=await launch({width:1280,height:800,developer:false})
try{
 const p=await b.page(pathToFileURL(resolve('dist/inlet.html')).href+'?manual=1&size=1280x800')
 await p.ready(65000);await b.wait(340)
 const ev=p.ev,stats={adapter:await ev('wl.renderer.device.adapterInfo.architecture')}
 const step=(n=1)=>ev('wl.step('+n+');wl.io.read()')
 const click=async q=>{await ev('document.querySelector('+JSON.stringify(q)+').click()')}
 const trial=async k=>{await click('[data-trial="'+k+'"]');return step()}
 const snap=async name=>{
  await ev('wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()')
  await b.wait(195)
  await p.shot('evidence/'+name+'.png')
 }
 const control=async (selector,value,event='input')=>ev('(()=>{const b=document.querySelector('+JSON.stringify(selector)+');b.value='+JSON.stringify(value)+';b.dispatchEvent(new Event("'+event+'"))})()')
 await click('[data-shot="9"]');await step(5);await snap('view-boat')
 await trial(1)
 const freezing=await step(96)
 assert(freezing.thermalState[1]>.18&&freezing.thermalState[1]<.9)
 assert.equal(freezing.thermalState[0],0)
 const ice=await step(200)
 assert.equal(ice.thermalState[1],1)
 await snap('view-winter')
 await click('[data-shot="7"]');await step(8);await snap('view-snow')
 await click('#focus');await click('#warm');const thaw=await step(320)
 stats.phase={freezing:freezing.thermalState.slice(0,2),ice:ice.thermalState.slice(0,2),thaw:thaw.thermalState.slice(0,2)}
 assert.equal(thaw.thermalState[1],0);assert(thaw.thermalState[0]>0)
 await snap('view-thaw')
 console.log(stats.phase)
 await trial(2)
 const fire=await step(27);await snap('view-fire')
 await click('#douse');const steam=await step(39)
 assert(steam.reaction[0]<.2&&steam.reaction[2]>.12)
 await snap('view-steam')
 await click('#relight');const spark=await step(125)
 assert(spark.reaction[0]>.5&&spark.reaction[1]>fire.reaction[1])
 stats.quench={before:fire.reaction,during:steam.reaction,after:spark.reaction}
 console.log(stats.quench)
 await trial(3);const safe=await step(46)
 assert(!safe.split&&safe.mechanical[0]>0)
 await snap('view-beam')
 await click('#overload');const broken=await step(88)
 assert(broken.split&&broken.mechanical[3]>safe.mechanical[3])
 await snap('view-fracture')
 await control('#force',0);assert((await step(10)).split)
 await click('#resetTrial');assert(!(await step()).split)
 await control('#beamType','Ok','change');await click('#overload')
 const oak=await step(60);assert(!oak.split)
 await click('#soak');const soaked=await step(70);assert(soaked.split)
 stats.beam={initial:safe.mechanical,pine:broken.mechanical,oak:oak.mechanical,wetOak:soaked.mechanical}
 console.log(stats.beam)
 await trial(4)
 await step(3);await snap('view-lamp')
 await ev('wl.io.write({lock:true});wl.step(1)')
 const six=await p.pixels()
 await click('#spectral');await step()
 const classic=await p.pixels()
 let d=0;for(let i=0;i<six.length;i+=4)if(Math.abs(six[i]-classic[i])>2)d++
 stats.optics={changed:d,px:six.length/4}
 assert(d>100)
 await click('#spectral');await ev('wl.io.write({lock:false})')
 await click('#corrode')
 const weathered=await step(242)
 stats.optics.corrosion=weathered.chemistry[0];assert(stats.optics.corrosion>.45)
 stats.optics.ironOxide=await ev('wl.state("effects.steelOxide")[2]')
 assert(stats.optics.ironOxide>0&&stats.optics.ironOxide<stats.optics.corrosion)
 await snap('view-verdigris')
 const melt=await step(210)
 assert(melt.waxState[1]>.98)
 await click('#lampPower')
 const solid=await step(430)
 assert(solid.waxState[1]<.01)
 stats.wax={heated:melt.waxState,cooled:solid.waxState}
 await snap('view-solid')
 console.log(stats.optics,stats.wax)
 await ev('document.getElementById("specimen").value="pier"')
 await trial(5);await step(5);await snap('view-fault')
 await click('#solve')
 for(let j=0;j<240&&await ev('document.getElementById("lab").classList.contains("busy")');j++)await b.wait(80)
 const fitted=await ev('({text:document.getElementById("resultText").textContent,before:document.getElementById("status").textContent,recipe:wl.state("main.correction"),lock:wl.state("main.lock")})')
 stats.calibration=fitted
 assert.equal(fitted.lock,0);assert(fitted.recipe[0]>.53&&fitted.recipe[1]===0,JSON.stringify(fitted))
 await snap('view-corrected')
 await click('#fault');assert(await ev('wl.state("main.correction")[1]>.8'))
 await control('#fibre','上漆胡桃木','change');await click('#solve')
 assert((await ev('document.getElementById("status").textContent')).includes('保留清漆'))
 await control('#fibre','','change')
 await click('#endTrial');await step(1)
 console.log(stats.calibration)
 stats.workload=[]
 for(const level of ['full','economy']){
  await control('#quality',level,'change')
  await click('[data-shot="1"]')
  await step(10)
  await snap('view-'+level)
  const r=await ev(`(async()=>{
   let draws=0,ms=[]
   const gpu=wl.renderer.device.queue
   for(let i=0;i<4;i++){
    const t=performance.now()
    for(let j=0;j<8;j++){wl.step(1);if(wl.frame(0))draws++}
    await gpu.onSubmittedWorkDone();ms.push((performance.now()-t)/8)
   }
   return {ms,frames:draws,triangles:wl.stats().triangles,width:document.getElementById('gpu').width,height:document.getElementById('gpu').height}
  })()`)
  assert.equal(r.frames,32)
  stats.workload.push({level,...r})
 }
 await p.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
 await trial(2);await step(3);await snap('view-phone')
 stats.errors=[...p.errors(),...await ev('wl.renderer.errors')]
 assert(!await ev('wl.trap'))
 assert.equal(stats.errors.length,0)
 writeFileSync('evidence/experience-review.json',JSON.stringify(stats,null,2))
 console.log(stats.workload)
}finally{await b.close()}
