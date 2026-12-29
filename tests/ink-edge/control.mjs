// Change only the presentation (including its embedded faces). Keep the
// archived sampler declarations, dimensions, points, materials and animation.
import {readFileSync} from 'node:fs'
export const legacy=readFileSync(new URL('../../evidence/cb016da/form-order.wl',import.meta.url),'utf8')
export function control(source){
  const a='presentation {',b='// Two touching faces'
  for(const s of [legacy,source])
    if(s.indexOf(a)<0||s.indexOf(b)<s.indexOf(a))throw Error('Missing presentation boundaries')
  return legacy.slice(0,legacy.indexOf(a))+source.slice(source.indexOf(a),source.indexOf(b))+legacy.slice(legacy.indexOf(b))
}
