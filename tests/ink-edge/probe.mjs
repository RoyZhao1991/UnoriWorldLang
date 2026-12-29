// Coverage-only draw of the real work. This is a validation variant, never timed.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {compile,defaultRead} from '../../src/compile.mjs'
import {webPage} from '../../src/web.mjs'
import {png} from '../../src/image.mjs'
import {launch} from '../browser.mjs'
import {observe} from '../orbit-peer/observe.mjs'
import {control} from './control.mjs'
import {analyze} from './score.mjs'

const [file,prefix,...options]=process.argv.slice(2)
assert.ok(file&&prefix,'node tests/ink-edge/probe.mjs work.wl /tmp/edge/base [--coverage outline] [--width 3840]')
let width=3840,coverage,sameFont=false
while(options.length){
  const flag=options.shift()
  if(flag==='--same-font'){sameFont=true;continue}
  const value=options.shift()
  if(flag==='--width')width=Number(value)
  else if(flag==='--coverage'){
    assert.match(value,/^[a-zA-Z_]\w*$/)
    coverage=value
  }else throw Error('Unexpected option '+flag)
}
assert.ok(Number.isSafeInteger(width)&&width>=640&&width<=7680&&width%16===0)
const height=width*9/16,out=label=>resolve(prefix+'-'+label)
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const write=(file,bytes)=>writeFileSync(file,bytes,{flag:'wx'})
const frames=[72,584,1123]
for(const name of ['probe.json',...frames.flatMap(n=>[n+'.png',n+'-ref.png'])]){
  assert.ok(!existsSync(out(name)),'Choose a new output prefix: '+out(name))
}
mkdirSync(dirname(out('probe.json')),{recursive:true})
const original=readFileSync(file,'utf8'),source=sameFont?control(original):original
if(!coverage&&/\bfn\s+cover\s*\(/.test(source))coverage='cover'
if(!coverage&&/\bfn\s+outline\s*\(/.test(source))coverage='outline'
if(/\bsample_field\s*\(/.test(source))assert.ok(coverage,'Missing clipping function in coverage probe')
const matte='material Coverage'+(coverage?' two_sided':'')+
  '{surface(f){return Surface{unlit:true,albedo:vec3(0.0),glow:vec3(1.0),normal:f.normal'+
  (coverage?',opacity:'+coverage+'(f)'+(coverage==='outline'?'.w':''):'')+'}}}'
const instrumented=source
  .replace(/^\s*mount instrument\(t,ballY\).+$/m,'')
  .replace(/sky\(d,lighting\)\s*\{[\s\S]*?\n\}/,matte+'\nsky(d,lighting){return vec3(0.0)}')
  .replace(/grade\s*\{.*?\}/,'grade{bloom:0.0,exposure:1.0,vignette:0.0}')
  .replace(/(draw \w+ with )(Satin|Glass|Liquid|Spark)\b/g,'$1Coverage')
assert.ok(instrumented.includes(matte)&&!instrumented.includes('mount instrument('))
assert.match(instrumented,/draw \w+ with Coverage/)
assert.ok([...instrumented.matchAll(/\bdraw \w+ with (\w+)/g)].every(m=>m[1]==='Coverage'),
  'Adjust the probe for the new material names')
assert.ok(instrumented.includes('grade{bloom:0.0,exposure:1.0,vignette:0.0}'))

// Observe the actual browser raster *before* WL places points. No replacement
// font, synthetic string, or second typography implementation is used.
function hook(){
  const c=CanvasRenderingContext2D.prototype,fill=c.fillText,im=c.getImageData
  const labels=new WeakMap()
  const masks=window.refMasks=new Map()
  c.fillText=function(text,x,y,...args){
    if(this.canvas.width>220&&this.canvas.height>220)labels.set(this,(labels.get(this)??'')+text)
    return fill.call(this,text,x,y,...args)
  }
  c.getImageData=function(...args){
    const data=im.apply(this,args)
    const key=labels.get(this)
    if(key){masks.set(key,{data,font:this.font});labels.delete(this)}
    return data
  }
}

async function shot(beat,id){
  const canvas=document.querySelector('canvas'),{width,height}=canvas
  const prior=wl.io.state().outputs.beat
  if(wl.step(beat-prior)||!wl.frame(0))throw Error('Expected a synchronous fresh frame')
  const {device}=wl.renderer
  const capture=await readOrbit(device,width,height)
  const {hdr}=orbitPixels
  let x0=width,y0=height,x1=0,y1=0
  const levels={}
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i++){
    const q=hdr[i]&2047
    if(!q)continue
    x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)
    levels[q]=(levels[q]??0)+1
  }
  if(x1<x0||x0<8||y0<8||x1>=width-8||y1>=height-8)throw Error('No ink or a clipped silhouette')
  x0=Math.max(0,x0-40);y0=Math.max(0,y0-40);x1=Math.min(width-1,x1+40);y1=Math.min(height-1,y1+40)
  function encode(w,h,get){
    const html=document.createElement('canvas')
    html.width=w;html.height=h
    const ctx=html.getContext('2d'),pix=ctx.createImageData(w,h)
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      pix.data[i]=pix.data[i+1]=pix.data[i+2]=get(x,y);pix.data[i+3]=255
    }
    ctx.putImageData(pix,0,0)
    return html.toDataURL().split(',')[1]
  }
  const toLinear=q=>q===0?0:(1+(q&63)/64)*Math.pow(2,(q>>6)-15)
  const raw=encode(x1-x0+1,y1-y0+1,(x,y)=>255*toLinear(hdr[(y+y0)*width+x+x0]&2047))
  const info=wl.io.imprint(id)
  const {data:mask,font}=refMasks.get(info.text)
  const ref=encode(mask.width,mask.height,(x,y)=>mask.data[(y*mask.width+x)*4+3])
  const {vendor,architecture,isFallbackAdapter}=device.adapterInfo
  const outputs=wl.io.state().outputs
  if(outputs.beat!==beat||outputs.status||outputs.fault||outputs.excursion!==0||
    wl.trap||wl.lost||wl.renderer.errors.length||wl.io.diagnose().length)throw Error('Invalid simulation or display state')
  return {beat,width,height,scale:wl.renderScale,samples:orbitSamples,vendor,architecture,isFallbackAdapter,
    info,fit:wl.io.imprint('shape').fit,font,capture,levels,x0,y0,x1,y1,raw,ref}
}

async function fontsForRun(p,{owner,run}){
  const {root}=await p.cdp('DOM.getDocument')
  const selector='[data-id="'+owner+'"] [data-run="'+run+'"]'
  const {nodeId}=await p.cdp('DOM.querySelector',{nodeId:root.nodeId,selector})
  assert.ok(nodeId,'Missing DOM node '+selector)
  const {fonts}=await p.cdp('CSS.getPlatformFontsForNode',{nodeId})
  assert.ok(fonts.some(f=>f.glyphCount>0),'No active font '+selector)
  return fonts
}

const dir=mkdtempSync(join(tmpdir(),'wl-ink-edge-'))
let browser
try{
  const wl=resolve(file),html=join(dir,'probe.html')
  // Keep relative asset and embedded font references rooted at the original file.
  const c=compile(wl,{portable:true,readFile:path=>path===wl?instrumented:defaultRead(path)})
  assert.deepEqual(c.diags.json(),[])
  const material=c.meta.materials.find(m=>m.name==='Coverage')
  assert.ok(material)
  assert.equal(!!material.mask,!!coverage,'Mismatched clipping in validation shader')
  if(coverage){
    for(const name of ['Satin','Glass','Liquid']){
      const m=c.meta.materials.find(m=>m.name===name)
      if(m)assert.ok(m.mask,'Authored material omits clipping: '+name)
    }
  }
  const page=webPage(c)
  write(html,page)
  const result={source:hash(source),instrumented:hash(instrumented),wasm:hash(c.wasm),page:hash(page),
    width,height,coverage:coverage??null,rows:[]}
  browser=await launch({width,height,developer:false})
  const p=await browser.page('about:blank')
  try{
    await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await p.cdp('Network.enable')
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
    await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')();('+hook+')()'})
    await p.cdp('Page.navigate',{url:pathToFileURL(html).href+'?manual=1&quality=native'})
    await p.ready(60000)
    await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)')
    await p.cdp('DOM.enable')
    await p.cdp('CSS.enable')
    result.agent=await p.ev('navigator.userAgent')
    for (const [i,beat] of frames.entries()){
      const id=['shape','order','figure'][i]
      if(id==='figure'){
        // Let the 480 ms digit morph settle before judging zero's counter.
        await p.ev('wl.step(1087-wl.io.state().outputs.beat);wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone().then(()=>true)')
      }
      const {raw,ref,...obs}=await p.ev('('+shot+')('+beat+',"'+id+'")',45000)
      assert.ok(obs.width===width&&obs.height===height&&obs.samples===4&&!obs.isFallbackAdapter&&obs.scale===1)
      assert.equal(obs.capture.hdrFormat,'rg11b10ufloat')
      assert.ok(obs.capture.peak===1&&Object.keys(obs.levels).every(k=>[832,896,928,960].includes(Number(k))))
      assert.equal(obs.info.status,1)
      assert.equal(obs.info.points,12288)
      assert.equal(obs.info.text,['形','序','30'][i])
      if(id==='figure')assert.equal(obs.info.progress,1)
      obs.platformFonts=await fontsForRun(p,obs.info)
      const bytes=Buffer.from(raw,'base64'),r=Buffer.from(ref,'base64')
      write(out(beat+'.png'),bytes)
      write(out(beat+'-ref.png'),r)
      obs.geometry={sha:hash(bytes),...analyze(png(bytes))}
      obs.reference={sha:hash(r),...analyze(png(r))}
      result.rows.push(obs)
      console.log(beat,obs.info.text,obs.platformFonts.map(f=>f.postScriptName||f.familyName),
        'enclosed gaps',obs.geometry.holes,'reference',obs.reference.holes)
    }
    assert.deepEqual(p.errors(),[])
  }finally{await p.close()}
  write(out('probe.json'),JSON.stringify(result,null,2)+'\n')
}finally{
  try{await browser?.close()}finally{rmSync(dir,{recursive:true,force:true})}
}
