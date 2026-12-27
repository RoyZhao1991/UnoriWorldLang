import {inletVision} from "./visual-bundle.mjs"
import {readFileSync} from 'node:fs'
import {library,resolveMatter,rgb} from '../../../src/matter.mjs'
export function inletPanel(){
 const names=[...library.filter(m=>m.structure==='wood').map(m=>m.name),'风化橡木','上漆胡桃木']
 const choices=names.map((name,i)=>{
  const p=resolveMatter(name).profile
  return {name,id:i<names.length-2?p.id:name,ports:{
   density:p.density,loadLaw:p.response.load,woodTone:[...rgb(p.color),1],woodFinish:[p.rough,p.coat,p.coatRough,p.anisotropy],woodDetail:[p.wear,p.scale,p.ior,0]
  }}
 })
 const read=n=>readFileSync(new URL(n,import.meta.url),'utf8')
 const model=JSON.parse(read('../../../src/wood-model.json')).model
 const scoring=inletVision()+read('../../../src/look.mjs').replaceAll('export function','function')+'\nconst learned='+JSON.stringify(model)
 const controls=read('../src/inlet/bench.js').replace('/* PROFILE_MODEL */',()=>scoring).replace('/* VISION_PANEL */',()=>read('../src/inlet/vision.js'))
 return read('../src/panel.html').replace('/* MATERIAL_CHOICES */[]',JSON.stringify(choices)).replace('<!-- EXPERIMENTS -->',()=>read('../src/inlet/bench.html')).replace('/* CONTROLS */',()=>controls)
}
