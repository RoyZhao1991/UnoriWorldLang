import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';

export const file=join(ROOT,'acceptance/07/mirror-resident.wl');
export const build=(edit=s=>s,options={})=>compile(file,{
  portable:true,verify:validate,readFile:overlay({[file]:edit}),...options
});
export const unowned=s=>s.replace('reside Badge when want -> status','');
export const both=s=>s.replace('[true,false]','[true,true]');
export const cached=s=>s.replace('curve:"linear"','curve:"linear",rayHitCache:true');
export const triangles=([a,b])=>2+[1560,780,0][a]+[1872,936,0][b];

export async function press(p,...keys){
  for(const k of keys){await p.key(k,true);await p.key(k,false);}
  if(keys.length)await p.ev('wl.step(1)');
}
export function state(p,settle=true){
  return p.ev(`(async()=>{
    wl.frame(0);
    const {meta,i32,sections}=wl.prog,L=meta.layout;
    if(${settle}){await sections.detail?.request(true);wl.frame(0);}
    const ids=meta.rayResidency??[],step=meta.lodLevels*meta.batches.length;
    const counts=ids.map(id=>{
      let total=0;
      for(let i=0;i<L.count.words;i++)
        if(meta.batches[Math.floor(i%step/meta.lodLevels)].mesh===id)
          total+=i32[(L.count.addr>>2)+i];
      return total;
    });
    const s=wl.world.cinema.stats;
    return {counts,builds:s.rayBuilds,triangles:s.rayTriangles,
      status:wl.state('mirror-resident.status'),want:wl.state('mirror-resident.want'),
      detail:sections.detail?.stats,gpu:wl.renderer.geometry};
  })()`);
}
