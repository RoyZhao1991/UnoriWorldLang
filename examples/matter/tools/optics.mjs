// Fresnel power for an unpolarized incident wave at an air/conductor boundary.
// Preintegrate six measured bands into three display channels, offline.
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const {data}=JSON.parse(readFileSync(new URL('../../../src/optical-samples.json',import.meta.url)))
export function power(cos,n,k){
 const c=Math.max(0,Math.min(1,cos)),s=1-c*c
 const a=n*n-k*k-s,d=Math.hypot(a,2*n*k),z=Math.sqrt(Math.max(0,(d+a)*.5))
 if(!k&&n===1)return 0
 if(c===0)return 1
 const rs=(d+c*c-2*c*z)/(d+c*c+2*c*z)
 const rp=rs*(d*c*c+s*s-2*c*z*s)/Math.max(1e-12,d*c*c+s*s+2*c*z*s)
 return .5*(rs+rp)
}
export function spectrum(id,c){
 const v=data[id].nk.map(([n,k])=>power(c,n,k))
 return [.55*v[4]+.45*v[5],.43*v[2]+.57*v[3],.54*v[0]+.46*v[1]]
}
export function generateSpectra(){
 const arr=Object.keys(data).flatMap(id=>Array.from({length:17},(_,i)=>'vec3f('+spectrum(id,i/16).map(c=>c.toFixed(7)).join(',')+')'))
 return 'const materialSpectra=array<vec3f,'+arr.length+'>('+arr.join(',\n')+');\n'
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const out=new URL('../../../runtime/spectral.wgsl',import.meta.url)
 writeFileSync(out,generateSpectra())
}
