import {launch} from '../../../src/chrome.mjs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const b=await launch({width:1280,height:720,developer:false})
const codec=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','pipe:0','-an','-c:v','libx264','-threads','4','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart','dist/Embers-Vision-V3.mp4'],{stdio:['pipe','ignore','inherit']})
const done=once(codec,'exit')
function installStudio(){
 const canvas=(w,h)=>{
   const el=document.createElement('canvas');el.width=w;el.height=h
   return el.getContext('2d',{alpha:false})
 }
 const ctx=canvas(1280,720),grid=canvas(1500,610)
 const text=(c,word,x,y,s,tint='#fef6e6',weight=500)=>{
   c.fillStyle=tint;c.font=weight+' '+s+'px "PingFang SC",system-ui,sans-serif';c.fillText(word,x,y)
 }
 const photo=async(c=ctx)=>{
   const rgba=await wl.pixels(0)
   c.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer,rgba.byteOffset,rgba.byteLength),1280,720),0,0)
 }
 const shade=(top,bottom,a)=>{
   const g=ctx.createLinearGradient(0,top,0,bottom)
   g.addColorStop(0,'rgba(4,11,14,'+a+')');g.addColorStop(1,'rgba(4,11,14,0)')
   ctx.fillStyle=g;ctx.fillRect(0,top,1280,bottom-top)
 }
 const jpeg=c=>c.canvas.toDataURL('image/jpeg',.958).split(',')[1]
 const gold='#ffd191'
 const click=selector=>document.querySelector(selector).click()
 window.cover=async()=>{
   grid.fillStyle='#10191e';grid.fillRect(0,0,1500,610)
   text(grid,'余烬与潮汐',28,47,26,'#ffefd3',600)
   text(grid,'U N O R I     /     M A T T E R    0 3',1200,45,15,gold)
   const labels=['裸铜','干燥铜绿','铜绿上的水膜']
   const note=['氧化 0%     /     水膜 0%','氧化 94%     /     水膜 0%','氧化 94%     /     水膜 100%']
   for(let i=0;i<3;i++){
     click('[data-climate="'+['polish','flake','film'][i]+'"]')
     wl.io.write({lock:true});wl.step(1)
     await photo()
     const x=23+488*i
     grid.drawImage(ctx.canvas,398,105,484,445,x,77,478,440)
     text(grid,labels[i],x+6,555,24,'#fff5df',600)
     text(grid,note[i],x+6,587,17,gold)
   }
   wl.io.write({lock:false});wl.step(1)
   return jpeg(grid)
 }
 window.stage=async id=>{
   const picker=document.getElementById('specimen')
   picker.value=id;picker.dispatchEvent(new Event('change'))
   wl.step(2)
   await document.getElementById('solve').onclick()
   const result=JSON.parse(document.querySelector('#status').dataset.review)
   return {label:result.best.profile.name,initial:result.before.obs.rmse,final:result.best.obs.rmse,changed:result.changed}
 }
 window.renderV3=async (j,n,index,total,title,sub)=>{
   const clamp=t=>Math.min(1,Math.max(0,t))
   const t=j/(n-1),u=clamp((t-.20)/.58),wipe=u*u*(3-2*u)
   let cut=-1,preset
   if(index===0){
     preset=[.94*wipe,0,.94*wipe,0]
     sub='氧化 '+Math.round(preset[0]*100)+'%     /     水膜 0%'
   }else if(index===1){
     preset=[.94,0,.94,0]
     cut=1-wipe
   }else if(index===2){
     preset=[.94,wipe,.94,0]
     sub='氧化 94%     /     水膜 '+Math.round(100*wipe)+'%'
   }else cut=1-wipe
   if(cut===1)cut=2
   if(cut===0)cut=-1
   if(preset)wl.io.write({weatherTest:preset})
   wl.io.write({cut})
   wl.step(2);await photo()
   if(cut>0&&cut<1){
    const x=cut*1280
    ctx.fillStyle='#ffe7c2e8';ctx.fillRect(x-1,0,2,720)
    if(cut>.105&&cut<.895){
      ctx.textAlign='center'
      const labels=index===1?['上一版','当前版']:['误配','校正后']
      for(let k=0;k<=1;k++){
        const dx=x+(k===0?-57:57)
        ctx.fillStyle='#111b20db';ctx.beginPath();ctx.roundRect(dx-43,501,86,33,7);ctx.fill()
        text(ctx,labels[k],dx,524,16)
      }
      ctx.textAlign='left'
    }
   }
   shade(0,133,.72);shade(720,562,.86)
   text(ctx,'余烬与潮汐',42,52,28,'#fff5e5',600)
   text(ctx,'U N O R I   /   M A T T E R   0 3',43,79,13,gold)
   ctx.textAlign='right'
   text(ctx,'0'+(index+1)+'   /   0'+total,1238,50,16)
   text(ctx,sub,1238,666,19)
   ctx.textAlign='left'
   text(ctx,title,42,667,29,'#fff4df',600)
   ctx.fillStyle=gold;ctx.fillRect(42,693,(index+t)/total*1196,2)
   return jpeg(ctx)
 }
}
try{
 const p=await b.page(pathToFileURL(resolve('dist/inlet.html')).href+'?manual=1&size=1280x720')
 await p.ready(100000);await b.wait(260)
 const ev=p.ev
 await ev('('+installStudio.toString()+')()')
 const click=sel=>ev('document.querySelector('+JSON.stringify(sel)+').click()')
 const key=async k=>{await p.key(k,true);await p.key(k,false)}
 await click('[data-trial="4"]');await ev('wl.step(45)')
 await key('KeyM')
 writeFileSync('evidence/patina-triptych.jpg',Buffer.from(await ev('cover()'),'base64'))
 const series=[
  ['KeyL','裸铜到干燥铜绿',116,''],
  ['KeyM','干锈层 · 新旧对照',102,'同机位     /     相同氧化量与光照'],
  ['KeyM','锈层上形成水膜',120,''],
  ['Cu','铜 · 金属反射',102],
  ['Ve','丝绒 · 纤维绒光',102],
  ['Pi','松木 · 清漆误配',102],
  ['Gl','玻璃 · 散射与折射',102],
  ['Ph','荧光体 · 自发光',102]
 ]
 const readings={}
 for(const [i,[code,title,n,desc]] of series.entries()){
  let summary=desc
  if(i<3)await key(code)
  else{
    if(i===3)await click('[data-trial="5"]')
    const info=await ev('stage('+JSON.stringify(code)+')')
    readings[code]=info
    summary='AI 校正    /    RGB 误差 '+info.initial.toFixed(1)+'  →  '+info.final.toFixed(1)+'    (0–255)'
    assert(info.initial>info.final)
  }
  for(let j=0;j<n;j++){
    const page=await ev('renderV3(...'+JSON.stringify([j,n,i,series.length,title,summary])+')')
    const frame=Buffer.from(page,'base64')
    if(j===Math.floor(n*.85))writeFileSync('evidence/v3-film-'+i+'.jpg',frame)
    if(!codec.stdin.write(frame))await once(codec.stdin,'drain')
  }
  console.log(code,title,n)
 }
 assert(!p.errors().length&&!await ev('wl.trap||wl.renderer.errors.length'))
 writeFileSync('evidence/vision-film.json',JSON.stringify(readings,null,2))
}finally{
 codec.stdin.end()
 await b.close()
 const [code]=await done
 assert.equal(code,0)
}
