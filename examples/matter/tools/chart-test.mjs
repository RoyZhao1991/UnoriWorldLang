import {launch} from '../../../src/chrome.mjs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const browser=await launch({width:1440,height:966,developer:false})
try{
 const p=await browser.page(pathToFileURL(resolve('dist/chart.html')).href+'?manual=1')
 await p.ready(60000)
 const ev=p.ev
 await ev('wl.step(1);wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()')
 await browser.wait(350)
 await p.shot('evidence/chart.png')
 const {count,pine,boot}=await ev('({count:document.querySelectorAll("[data-id]").length,pine:document.querySelector("[data-id=Pi]").href,boot:wl.navigationMs})')
 assert.equal(count,60)
 assert(pine.endsWith('atlas.html#Pi'))
 await ev('document.getElementById("rotate").click()')
 const bench=await ev(`(async()=>{
   const checks=[]
   let frames=0
   for(let batch=0;batch<5;batch++){
     const start=performance.now()
     for(let i=0;i<15;i++){wl.step(1);if(wl.frame(0))frames++}
     await wl.renderer.device.queue.onSubmittedWorkDone()
     checks.push((performance.now()-start)/15)
   }
   return {adapter:wl.renderer.device.adapterInfo.architecture,frames,width:document.querySelector('canvas').width,height:document.querySelector('canvas').height,msPerFrame:checks,batchFrames:15,view:wl.stats().views[0],errors:wl.renderer.errors,trap:wl.trap}
 })()`)
 assert.equal(bench.view.instances,60)
 assert.equal(bench.frames,75)
 assert.deepEqual([...p.errors(),...bench.errors],[])
 assert(!bench.trap)
 const a=await browser.page(pine)
 await a.ready();await browser.wait(400)
 assert.equal(await a.ev('document.querySelector("[data-id][aria-pressed=true]").dataset.id'),'Pi')
 assert.equal(await a.ev('wl.io.read().properties[0]'),520)
 assert.deepEqual(a.errors(),[])
 const report={...bench,boot,link:'atlas.html#Pi'}
 writeFileSync('evidence/chart-review.json',JSON.stringify(report,null,2))
 console.log(report)
}finally{await browser.close()}
