import {launch} from '../../../src/chrome.mjs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const b=await launch({width:1280,height:720,developer:false})
const codec=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','pipe:0','-an','-c:v','libx264','-threads','4','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart','dist/Embers-and-Tides.mp4'],{stdio:['pipe','ignore','inherit']})
const done=once(codec,'exit')
try{
 const p=await b.page(pathToFileURL(resolve('dist/inlet.html')).href+'?manual=1&size=1280x720')
 await p.ready(80000);await b.wait(350)
 const ev=p.ev
 await ev(`(()=>{
   const surface=document.createElement('canvas');surface.width=1280;surface.height=720
   const ctx=surface.getContext('2d',{alpha:false})
   const draw=(s,x,y,size,color='#fff8e9',bold=500)=>{
    ctx.font=bold+' '+size+'px "PingFang SC",system-ui,sans-serif';ctx.fillStyle=color;ctx.fillText(s,x,y)
   }
   const shade=(y,z,alpha)=>{
     const g=ctx.createLinearGradient(0,y,0,z)
     g.addColorStop(0,'rgba(2,9,14,'+alpha+')');g.addColorStop(1,'rgba(2,9,14,0)')
     ctx.fillStyle=g;ctx.fillRect(0,y,1280,z-y)
   }
   window.frameFilm=async (index,name,frame,count,speed,ports)=>{
     let cut=-1
     if(index<2){
       const u=Math.max(0,Math.min(1,(frame/count-.17)/.62))
       cut=1-u*u*(3-2*u)
       if(cut<.001)cut=-1
       if(cut>.999)cut=2
     }
     wl.io.write({...ports,cut});wl.step(speed)
     const pixels=await wl.pixels(0)
     ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer,pixels.byteOffset,pixels.byteLength),1280,720),0,0)
     const o=wl.io.read(),pct=x=>Math.round(x*100)+'%'
     const lines=[
       cut>.5?'原始木材':'木纤维与局部水膜',
       cut>.5?'原始树冠':'树皮、针叶和背光透射',
       '水温 '+o.thermalState[0].toFixed(1)+' °C    /    冰相 '+pct(o.thermalState[1]),
       '木材 '+Math.round(o.thermalState[2])+' °C    /    累计蒸发 '+Math.round(o.reaction[2]*1000)+' g',
       Math.round(ports.loadN)+' N    /    '+(o.split?'横板断裂':'挠度 '+(o.mechanical[0]*1000).toFixed(1)+' mm'),
       '铜绿 '+pct(o.chemistry[0])+'    /    蜡温 '+o.waxState[0].toFixed(1)+' °C',
       ports.correction?.[1]>.5?'误配样本    /    清漆 95%':'校正结果    /    清漆 0%'
     ]
     if(cut>0&&cut<1){
       ctx.fillStyle='#fffbe9d9';ctx.fillRect(cut*1280-1,0,2,720)
       if(cut>.14&&cut<.86){
         ctx.textAlign='center'
         for(const [x,s] of [[cut*1280-57,'优化前'],[cut*1280+57,'优化后']]){
           ctx.fillStyle='#11171bd9';ctx.beginPath();ctx.roundRect(x-39,309,78,34,7);ctx.fill()
           draw(s,x,332,16)
         }
         ctx.textAlign='left'
       }
     }
     shade(0,135,.58);shade(720,561,.78)
     draw('余烬与潮汐',40,53,28,'#fff6df',600)
     draw('U N O R I    /    M A T T E R    0 2',42,79,13,'#ffcf93')
     draw('0'+(index+1)+'   /   07',1153,51,17,'#fff6df',500)
     draw(name,40,670,28,'#fff7e8',600)
     ctx.textAlign='right';draw(lines[index],1238,669,20,'#fff6e8',500);ctx.textAlign='left'
     ctx.fillStyle='#fbc37b';ctx.fillRect(40,694,1200*(index+frame/count)/7,2)
     return surface.toDataURL('image/jpeg',.954).split(',')[1]
   }
 })()`)
 const list=[
  ['Digit9','舢板 · 木材反光',101,0],
  ['Digit7','树林 · 叶面透光',98,0],
  ['KeyI','冬潮 · 水面凝固',132,1],
  ['Digit4','余烬 · 熄火与复燃',156,2],
  ['KeyJ','松木 · 载荷与破坏',106,3],
  ['KeyL','铜灯 · 氧化与熔蜡',145,4],
  ['Digit6','裸木 · AI 高光校正',98,5]
 ]
 const result=JSON.parse((await import('node:fs')).readFileSync('evidence/experience-review.json')).calibration.recipe
 for(const [i,[key,title,count,trial]] of list.entries()){
   await p.key(key,true);await p.key(key,false)
   const port={trial,cycle:i+1,sampan:[0,2,4].includes(i),loadN:0,optical:true,fidelity:1,wetting:0,climate:[-28,0,0,0]}
   for(let j=0;j<count;j++){
     let step=2
     if(i===2&&j<19)port.climate=[5,0,0,0]
     if(i===2&&j>=19)port.climate=[-28,0,0,0]
     if(i===3)port.climate=[0,j>=28&&j<61?.68:0,j>=73&&j<119?696000:0,0]
     if(i===4)port.loadN=260+1740*Math.min(1,j/46)
     if(i===5){port.climate=[0,0,1,j>15?1:0];step=3}
     if(i===6)port.correction=j<count*.46?[.18,.95,.12,1]:result
     const data=await ev('frameFilm('+[i,JSON.stringify(title),j,count,step,JSON.stringify(port)].join(',')+')')
     const buf=Buffer.from(data,'base64')
     if(j===Math.round(count*.74))writeFileSync('evidence/film-'+(i+1)+'.jpg',buf)
     if(!codec.stdin.write(buf))await once(codec.stdin,'drain')
   }
   console.log(title,count,'frames')
 }
 assert(!p.errors().length&&!await ev('wl.trap||wl.renderer.errors.length'))
}finally{
 codec.stdin.end()
 await b.close()
 const [code]=await done
 assert.equal(code,0)
}
