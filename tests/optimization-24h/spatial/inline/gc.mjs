import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const file=resolve('hold/examples/skerry/main.wl');
const input=JSON.stringify({file,text:readFileSync(file,'utf8')});
const out={utc:new Date(),raw:[]};
for(const project of ['hold','tip-measured','tip-measured','hold','hold','tip-measured','tip-measured','hold']){
  const p=spawnSync(process.execPath,['--trace-gc',fileURLToPath(new URL('./cold.mjs',import.meta.url)),'--worker',project],{encoding:'utf8',input});
  assert.equal(p.status,0,p.stderr);
  const lines=p.stdout.trim().split('\n');
  const result=JSON.parse(lines.find(s=>s.startsWith('{"import":')));
  const gc=lines.filter(s=>s.startsWith('[')).map(line=>line.slice(line.indexOf(']')+1).trim());
  const major=gc.filter(s=>!/Scavenge/.test(s));
  console.error(project,result.peakRssKiB,'cycles',gc.length,'major',major.length,...major.map(m=>m.slice(0,70)));
  out.raw.push({project,result,gc});
}
console.log(JSON.stringify(out));
