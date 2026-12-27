import {launch} from '../../../src/chrome.mjs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {writeFileSync} from 'node:fs'
import {woodFeatures,predict} from '../../../src/look.mjs'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const browser=await launch({width:768,height:480,developer:false})
try{
 const p=await browser.page(pathToFileURL(resolve('dist/inlet.html')).href+'?manual=1&size=768x480')
 await p.ready(60000);await browser.wait(250)
 const training=[],validation=[]
 const poses=['Digit6','Digit9','Digit4']
 for(const cam of poses){
   await p.key(cam,true);await p.key(cam,false)
   await p.ev('wl.io.write({cut:-1,trial:5,fidelity:1,lock:true,sampan:'+(cam==='Digit9')+'});wl.step(1)')
   const rows=await p.ev(`(async()=>{
      const features=${woodFeatures.toString()}
      const capture=async correction=>{
        wl.io.write({correction});wl.step(1)
        return new Uint8Array(await wl.pixels(0))
      }
      const ref=await capture([0,0,0,0]),white=await capture([0,0,0,-1]),black=await capture([0,0,0,-2])
      const rows=[]
      for(const rough of [.12,.28,.45,.61,.74,.82,.91])for(const coat of [0,.24,.69,.97]){
        const current=await capture([rough,coat,.12,1])
        const obs=features(ref,current,white,black,768)
        rows.push({rough,coat,...obs})
      }
      return rows
   })()`)
   for(const row of rows){
     // Labels encode the dry timber brief, not universal human preferences.
     const label=Number(row.coat>=.24||row.rough<.5)
     ;(cam==='Digit4'?validation:training).push({...row,label,cam})
   }
   console.log(cam,rows.length,rows[0].count)
 }
 const n=training.length,mean=training[0].features.map((_,i)=>training.reduce((v,r)=>v+r.features[i],0)/n)
 const sd=mean.map((m,i)=>Math.max(.002,Math.sqrt(training.reduce((v,r)=>v+(r.features[i]-m)**2,0)/n)))
 const model={w:mean.map(()=>0),bias:0,mean,sd}
 for(let step=0;step<1700;step++){
   const res=training.map(o=>o.label-predict(model,o.features))
   model.bias+=.15*res.reduce((v,y)=>v+y,0)/n
   model.w=model.w.map((w,i)=>w+.15*(res.reduce((v,y,j)=>v+y*(training[j].features[i]-mean[i])/sd[i],0)/n-.001*w))
 }
 const evaluate=rows=>rows.filter(o=>(predict(model,o.features)>.5)===!!o.label).length
 const scores={train:evaluate(training),trainN:n,holdout:evaluate(validation),holdoutN:validation.length}
 console.log(scores)
 assert(!p.errors().length&&!await p.ev('wl.trap||wl.renderer.errors.length'))
 writeFileSync('evidence/look-fit.json',JSON.stringify({scores,training,validation},null,2))
 writeFileSync('../../src/wood-model.json',JSON.stringify({model,scores},null,2))
}finally{await browser.close()}
