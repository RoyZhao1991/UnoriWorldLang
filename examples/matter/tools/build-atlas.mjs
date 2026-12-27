import {visualBundle} from "./visual-bundle.mjs"
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const dest='dist/atlas.html'
const read=name=>readFileSync(name,'utf8')
mkdirSync('dist',{recursive:true})
execFileSync(process.execPath,['../../wl.mjs','web','src/atlas/main.wl','--verify','-o',dest],{stdio:'inherit'})
const ui=read('src/atlas/panel.html')+'\n<script type="module">\n'+read('../../src/matter.mjs')+'\n'+visualBundle()+read('src/atlas/vision.js')+'\n'+read('src/atlas/ui.mjs')+'\n</script>\n'
writeFileSync(dest,read(dest).replace('lang="en"','lang="zh-CN"').replace('</body>',()=>ui+'</body>'))
