import {readFileSync} from 'node:fs'
import {makeVision} from '../../../src/vision.mjs'
export function visualBundle(){
 const read=n=>readFileSync(new URL('../../../src/'+n,import.meta.url),'utf8')
 const weights=JSON.parse(read('vision-model.json'))
 return 'const vision=('+makeVision.toString()+')(), visionModel='+JSON.stringify(weights)+';\n'
}
export function inletVision(){
 const code=readFileSync(new URL('../../../src/matter.mjs',import.meta.url),'utf8').replace(/^export /gm,'')
 return 'const vCatalog=(()=>{\n'+code+'\nreturn {pack,resolveMatter,groups,library,declaration}})();\n'+visualBundle()
}
