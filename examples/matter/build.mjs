// Build the three offline pages with the compiler from this checkout.
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {inletPanel} from './tools/inlet-panel.mjs'
import {generate} from './tools/catalog.mjs'
import {bake} from './tools/frond.mjs'
const root=fileURLToPath(new URL('../../',import.meta.url))
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const run=(...args)=>execFileSync(process.execPath,args,{stdio:'inherit'})
mkdirSync('dist',{recursive:true})
mkdirSync('evidence',{recursive:true})
if(process.argv.includes('--test')){
 execFileSync(process.execPath,['--test','tests/matter*.test.mjs'],{cwd:root,stdio:'inherit'})
}
if(process.argv.includes('--regenerate')){
 run('tools/optics.mjs')
 writeFileSync('src/matter/constants.wl',generate())
 bake('src/matter/cluster.png')
}
const out='dist/inlet.html'
run('../../wl.mjs','web','src/inlet/main.wl','--notice','../shared/maps/SOURCES.md','-o',out,'--verify')
const page=readFileSync(out,'utf8').replace('lang="en"','lang="zh-CN"')
if(!page.includes('</body>'))throw Error('Cannot locate web host body')
writeFileSync(out,page.replace('</body>',()=>inletPanel()+'</body>'))
run('tools/build-atlas.mjs')
run('tools/build-chart.mjs')
writeFileSync('dist/catalog.json',execFileSync(process.execPath,['../../wl.mjs','catalog','matter','--json']))
if(process.argv.includes('--test')){
 for(const tool of ['atlas-test','chart-test','test','experience-test','vision-test','vision-live'])run('tools/'+tool+'.mjs')
}
if(process.argv.includes('--film'))run('tools/vision-film.mjs')
