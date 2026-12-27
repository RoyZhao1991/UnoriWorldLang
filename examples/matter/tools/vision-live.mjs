import {launch} from '../../../src/chrome.mjs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const b=await launch({width:1366,height:820,developer:false})
try{
 const p=await b.page(pathToFileURL(resolve('dist/inlet.html')).href)
 const ev=p.ev
 await p.ready(105000);await b.wait(920)
 const actual=()=>ev('({phase:wl.io.read().chemistry,trial:wl.state("main.trial"),sec:wl.io.read().seconds,lock:wl.state("main.lock"),time:document.querySelector("#resultText").textContent})')
 const click=async q=>{await ev('document.querySelector('+JSON.stringify(q)+').click()');await b.wait(300)}
 const start=await actual()
 assert.equal(start.trial,4)
 assert(Math.abs(start.phase[0]-.94)<.0001&&start.phase[1]===0)
 await p.shot('evidence/start-v3.png')
 await click('#macro');await click('[data-climate="film"]')
 assert.equal((await actual()).phase[1],1)
 await click('#corrode')
 const during=await actual()
 assert(during.phase[0]>=.93)
 await click('#corrode');await b.wait(420)
 const after=await actual()
 assert(after.phase[0]>=.93&&after.phase[1]<.85)
 await click('[data-trial="5"]')
 await click('#solve')
 assert(await p.until('!document.getElementById("lab").inert',20000))
 const s=await actual()
 assert(s.lock===0)
 const corrected=await ev('JSON.parse(document.querySelector("#status").dataset.review).best.obs.rmse')
 assert(corrected<=4.51)
 await click('#fault');assert.equal(await ev('wl.state("main.cut")'),2)
 await click('#solve');assert.equal(await ev('wl.state("main.cut")'),-1)
 assert((await actual()).sec>s.sec)
 await click('[data-mode="d"]')
 await p.shot('evidence/active-v3.png')
 await p.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
 await b.wait(650)
 await p.shot('evidence/active-mobile-v3.png')
 assert(!p.errors().length&&!await ev('wl.trap||wl.renderer.errors.length'))
 writeFileSync('evidence/vision-live.json',JSON.stringify({start,during,after,s,corrected},null,2))
 console.log('Interactive entry, weather continuity and live calibration verified',corrected)
}finally{await b.close()}
