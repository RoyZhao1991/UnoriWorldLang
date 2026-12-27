import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
const here=name=>new URL(name,import.meta.url);
const c=compile(fileURLToPath(here('main.wl')),{portable:true});
const [rig]=c.meta.rigs;
const controls=readFileSync(here('controls.html'),'utf8')
  .replace('{{joints}}',rig.joints.length).replace('{{twists}}',rig.twists.length);
const html=webPage(c).replace('lang="en"','lang="zh-CN"').replace('</body>',()=>controls+'</body>');
writeFileSync(here('index.html'),html);
