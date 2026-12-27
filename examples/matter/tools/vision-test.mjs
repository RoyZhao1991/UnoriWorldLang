import {launch} from '../../../src/chrome.mjs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {writeFileSync} from 'node:fs'
import {library} from '../../../src/matter.mjs'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const b=await launch({width:1280,height:800,developer:false})
const checks={}
try{
 for(const scene of ['inlet','atlas']){
  const lamp=scene==='inlet'
  const p=await b.page(pathToFileURL(resolve('dist/'+scene+'.html')).href+'?manual=1&size=1280x800')
  const ev=p.ev
  await p.ready(95000);await b.wait(320)
  const click=selector=>ev('document.querySelector('+JSON.stringify(selector)+').click()')
  const snap=async name=>{
    await ev('wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()')
    await b.wait(180);await p.shot('evidence/v3-'+name+'.png')
  }
  const step=async n=>ev('wl.step('+(n||1)+');wl.io.read()')
  const change=(key,val,type='change')=>ev('(()=>{const e=document.getElementById('+JSON.stringify(key)+');e.value='+JSON.stringify(val)+';e.dispatchEvent(new Event('+JSON.stringify(type)+'))})()')
  const data={}
  checks[scene]=data
  if(lamp){
    await click('[data-trial="4"]');await step(23)
    await ev('wl.io.write({lock:true})')
    for(const key of ['polish','spot','flake','film']){
     await click('[data-climate="'+key+'"]')
     const {chemistry}=await step()
     if(['flake','film'].includes(key))assert(Math.abs(chemistry[0]-.94)<.00001)
     assert.equal(chemistry[1],key==='film'?1:0)
     await snap(key)
    }
    await click('[data-climate="flake"]')
    await click('#macro');await step();await snap('detail')
    await click('[data-climate="film"]');await step();await snap('detail-wet')
    await click('[data-climate="flake"]');await click('#focus');await step()
    await click('[data-mode="a"]');await step();await snap('old')
    await click('[data-mode="d"]');await step();await snap('split')
    await click('[data-mode="b"]');await click('[data-trial="5"]');await step()
    assert.equal(await ev('document.getElementById("specimen").options.length'),61)
  }
  for(const item of library){
   const key=item.id
   const sample=['Cu','Gl','Ve','Ph','Pi','W'].includes(key)
   if(lamp)await change('specimen',key)
   else{
     await click('[data-id="'+key+'"]')
     await click('#distort')
   }
   await step()
   if(sample&&lamp)await snap(key+'-before')
   const button=lamp?'#solve':'#repair',slot=lamp?'status':'lookInfo'
   const resp=await ev('(async()=>{await document.querySelector("'+button+'").onclick();const e=document.getElementById("'+slot+'");return [e.dataset.review,e.textContent]})()',35000)
   assert(resp[0],key+' '+resp[1])
   const {before,best,probes,changed}=JSON.parse(resp[0])
   const a=before.obs.rmse,d=best.obs.rmse
   assert.equal(before.profile.id,key)
   assert.equal(best.profile.id,key)
   assert(before.obs.count>=84&&best.obs.count===before.obs.count)
   for(const name of ['wet','oxideAmount','color','film','scale','scratch','dirt','wear','density','friction'])assert.equal(before.profile[name],best.profile[name])
   assert(d<=a+.0001)
   data[key]={before:a,after:d,masked:before.obs.count,riskBefore:before.risk,riskAfter:best.risk,move:best.move,probes,changed,profile:best.profile}
   if(sample){
    await snap(scene+'-'+key)
    console.log(scene,key,a.toFixed(2),d.toFixed(2),changed)
   }
   if(lamp){
    assert.equal(await ev('wl.state("main.isolate")'),0)
    assert.equal(await ev('wl.state("main.lock")'),1)
    assert.equal(await ev('wl.state("main.inspect")'),item.medium?2:1)
   }else{
    assert.equal(await ev('wl.state("main.pauseCalibration")'),0)
    await click('#revertLook');await step()
    assert(Math.abs(await ev('wl.state("main.aopt")[0]')-before.profile.rough)<1e-4)
   }
  }
  if(lamp){
   await change('specimen','Cu');await change('vAge',51,'input');await change('vWet',35,'input')
   await step();await ev('document.querySelector("#solve").onclick()')
   const z=await ev('JSON.parse(document.querySelector("#status").dataset.review)')
   assert.equal(z.best.profile.oxideAmount,.51);assert.equal(z.best.profile.film,.35)
   await click('[data-mode="d"]');await step();await snap('plate')
   await p.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
   await snap('portrait')
  }else{
   for(const text of ['上漆胡桃木','抛光铜','磨砂玻璃','潮湿的松木','拉丝铜，氧化 66%']){
    await change('phrase',text,'input');await ev('document.querySelector("#ask").requestSubmit()')
    await step(2)
    const source=await ev('document.querySelector("#code").textContent')
    await ev('document.querySelector("#repair").onclick()')
    assert.equal(source,await ev('document.querySelector("#code").textContent'))
   }
  }
  assert.equal(Object.keys(data).length,60)
  const improved=Object.values(data).filter(r=>r.after+.001<r.before).length
  assert.equal(improved,60)
  assert(Object.values(data).every(row=>row.after<=4.51))
  console.log(scene,improved,'improved',Object.keys(data).filter(k=>data[k].after+.001>=data[k].before))
  assert(!p.errors().length,JSON.stringify(p.errors()).slice(0,400))
  assert(!await ev('wl.trap||wl.renderer.errors.length'))
  writeFileSync('evidence/vision-review.json',JSON.stringify(checks,null,2))
  await p.close()
 }
}finally{await b.close()}
