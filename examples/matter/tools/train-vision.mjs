import {launch} from '../../../src/chrome.mjs'
import {makeVision} from '../../../src/vision.mjs'
import {library,resolveMatter,pack} from '../../../src/matter.mjs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {writeFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const vision=makeVision()
const records='evidence/vision-samples.json'
const rounding=(k,v)=>typeof v==='number'?Math.round(v*1e6)/1e6:v
const samples=[]
if(process.argv.includes('--refit'))samples.push(...JSON.parse(readFileSync(records)))
else{
 const b=await launch({width:480,height:320,developer:false})
 try{
  const p=await b.page(pathToFileURL(resolve('dist/atlas.html')).href+'?manual=1&size=384x256')
  await p.ready(65000);await b.wait(400)
  await p.ev('window.captureSuite=('+capture.toString()+')();window.exam=('+makeVision.toString()+')()')
  for(const [idx,angle] of [0,1.55,-2.6,-.97].entries()){
    for(const m of library){
     const r=resolveMatter(m.id).profile
     const goal={...r,...(idx===1?m.metal&&r.reactivity?{oxideAmount:.56}:m.medium?{scratch:.37}:{film:.41,wet:.33}:idx===2?{wear:.29,scratch:.13}:idx===3?{angle:37,dirt:.087}:{})}
     const series=[goal]
     for(let k=0;k<6;k++){
       const severity=idx===3?[.043,.72]:[.012+(k%3)*.028,.56+((k+idx)%4)*.14]
       for(const t of severity)series.push(vision.blend(goal,vision.fault(goal,k),t))
     }
     const ports=series.map(item=>Object.fromEntries(Object.entries(pack(item)).map(([k,v])=>['a'+k,v])))
     const rows=await p.ev('captureSuite('+JSON.stringify(ports)+','+angle+','+m.medium+')')
     assert(rows.length===12)
     for(const [j,x] of rows.entries()) samples.push([m.id,m.family,idx,Math.floor(j/2),j%2,x])
    }
    console.log('light',idx,'records',samples.length)
    writeFileSync(records,JSON.stringify(samples,rounding))
  }
  assert.equal((await p.ev('wl.renderer.errors.length')),0)
  assert(!p.errors().length)
 }finally{await b.close()}
}
function capture(){
 return async (ports,angle,isMedium)=>{
  const render=async (obj,isolate=0)=>{
    wl.io.write({...obj,lightingAngle:angle,isMedium,isolate,pauseCalibration:true,rotating:false,ratio:0,experiment:false,zoom:1})
    wl.step(1);return new Uint8Array(await wl.pixels(0))
  }
  const mask=exam.mask(await render(ports[0],1),await render(ports[0],-1),document.querySelector('#gpu').width)
  const ref=await render(ports[0])
  const rows=[]
  for(const obj of ports.slice(1))rows.push(exam.measure(ref,await render(obj),mask).x)
  return rows
 }
}
const rows=JSON.parse(readFileSync(records))
assert.equal(rows.length,2880)
const train=rows.filter(x=>x[2]!==3),test=rows.filter(x=>x[2]===3)
const n=train.length
const mean=train[0][5].map((_,j)=>train.reduce((s,r)=>s+r[5][j],0)/n)
const sd=mean.map((m,j)=>Math.max(.02,Math.sqrt(train.reduce((s,r)=>s+(r[5][j]-m)**2,0)/n)))
function fit(group,base=Array(mean.length+1).fill(0)){
 const data=group.map(r=>[[1,...r[5].map((v,j)=>(v-mean[j])/sd[j])],r[4]])
 const w=base.slice()
 for(let step=0;step<740;step++){
  const grad=w.map(()=>0)
  for(const [x,y] of data){
   let v=0
   for(let j=0;j<w.length;j++)v+=x[j]*w[j]
   const d=y-1/(1+Math.exp(-v))
   for(let j=0;j<w.length;j++)grad[j]+=d*x[j]
  }
  for(let j=0;j<w.length;j++)w[j]+=.19*(grad[j]/data.length-(group===train?.002:.019)*(w[j]-base[j]))
 }
 return w
}
const base=fit(train)
const families=Object.fromEntries([...new Set(train.map(r=>r[1]))].map(g=>[g,fit(train.filter(r=>r[1]===g),base)]))
const model={version:3,mean,sd,families}
function score(list){
 const counts=[0,0,0,0]
 for(const [,family,,,y,x] of list)counts[2*y+Number(vision.risk(model,{family},x)>=.5)]++
 return {total:list.length,hits:counts[0]+counts[3],tn:counts[0],fp:counts[1],fn:counts[2],tp:counts[3]}
}
const stats={trained:score(train),heldOut:score(test),groups:Object.fromEntries(Object.keys(families).map(g=>[g,score(test.filter(r=>r[1]===g))]))}
console.log(stats)
writeFileSync('../../src/vision-model.json',JSON.stringify(model,rounding,2))
writeFileSync('evidence/vision-fit.json',JSON.stringify(stats,null,2))
