// Exercise the offline verifier on throw-away copies of the archive.
// Do not write to the originals or start a browser.
import {copyFileSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';

const here=join(ROOT,'tests/orbit-sprint'),source=join(ROOT,'evidence/orbit-sprint');
const sandbox=mkdtempSync(join(here,'negative-'));
try{
  for(const kind of ['quality','probe','time'])for(const width of [1920,3840]){
    const name=kind+'-'+width+'.json';
    copyFileSync(join(source,name),join(sandbox,name));
  }
  const verify=()=>spawnSync(process.execPath,[join(here,'run.mjs'),'--archive',sandbox],{encoding:'utf8'});
  const good=verify();
  assert.equal(good.status,0,good.stderr);
  const cases=[
    ['quality','HDR',x=>x.runs[0].frames[36].hdr='0'.repeat(64)],
    ['quality','display',x=>x.runs[1].frames[101].rgba='1'.repeat(64)],
    ['quality','state',x=>x.runs[0].frames[80].state[7]++],
    ['quality','sampling',x=>x.runs[2].work.passes[0].targets[0][0][3]=1],
    ['probe','attachment',x=>x.runs[0].work.attachments[0].color[0][1]='store'],
    ['probe','duration',x=>x.runs[1].ns[65]=0],
    ['probe','fence',x=>x.runs[3].ns[96]=0],
    ['probe','feature',x=>x.runs[0].request.requiredFeatures=[]],
    ['time','telemetry',x=>x.runs[0].features.interval=1],
    ['time','device',x=>x.runs[4].device.isFallbackAdapter=true],
    ['time','latency',x=>x.runs[3].samples[0].rows[3][1]=0],
    ['time','short batch',x=>x.runs[7].samples[0].rows.pop()],
    ['time','wrong motion',x=>x.runs[0].samples[0].rows[1][2][6]+=1],
    ['time','sequence',x=>x.schedule.reverse()],
    ['time','binding',x=>x.quality='0'.repeat(64)]
  ];
  for(const [kind,name,edit] of cases){
    const file=join(sandbox,kind+'-3840.json'),original=readFileSync(file);
    const bad=JSON.parse(original);
    edit(bad);writeFileSync(file,JSON.stringify(bad));
    const report=verify();
    assert.notEqual(report.status,0,name);
    assert.match(report.stderr,/AssertionError/,name);
    writeFileSync(file,original);
  }
  console.log('Rejected',cases.length,'corrupted archives');
}finally{rmSync(sandbox,{recursive:true,force:true});}
