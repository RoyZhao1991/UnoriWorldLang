// node examples/wake/build.mjs path/to/game.html
import {fileURLToPath} from 'node:url';
import {readFileSync, writeFileSync} from 'node:fs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {instantiate} from '../../wl.mjs';
const here=name=>fileURLToPath(new URL(name,import.meta.url));
const route=instantiate(compile(here('map.wl')));
route.init();
const points=route.state('map.outline').map(x=>Number(x.toFixed(2)));
const hud=readFileSync(here('hud.html'),'utf8').replace('/*POINTS*/[]',JSON.stringify(points));
const page=webPage(compile(here('main.wl'),{portable:true,release:!process.argv.includes('--dev')}));
const target=process.argv[2]||'wake.html';
writeFileSync(target,page.replace('<html lang="en">','<html lang="zh-CN">').replace('</body>',()=>hud+'</body>'));
console.log(target);
