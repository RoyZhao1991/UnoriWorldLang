import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {program,observer,collect} from './pages.mjs';
import {compare} from './compare.mjs';
import {summarize,totals} from './stats.mjs';
import {witness} from './witness.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/exit-diff'),...widths]=process.argv.slice(2);
assert.ok(['--audit','--probe','--require-equal','--reference','--summary'].includes(mode));
let candidate;
if(widths[0]==='--candidate'){
  assert.ok(widths.length>=3,'--candidate <quality directory> <main.wl>');
  candidate={folder:resolve(widths[1]),entry:resolve(widths[2])};
  widths.splice(0,3);
}
for(const w of widths.length?widths.map(Number):[1920,3840]){
  assert.ok([1920,3840].includes(w));
  const h=w*9/16,solved=program(w,'solved'),derived=program(w,'derived',candidate);
  const header={w,h,solved:solved.archive,derived:derived.archive,observer,comparison:digest(compare.toString())};
  assert.deepEqual(solved.q.header.steps,derived.q.header.steps);
  assert.deepEqual(solved.q.setup.adapter,derived.q.setup.adapter);
  assert.equal(solved.q.setup.agent,derived.q.setup.agent);
  const poses=[];
  for(const [i,a] of solved.q.frames.entries()){
    const b=derived.q.frames[i];
    for(const key of ['phase','values','ticks','state','faces','passes','cinemaPasses','submits','hdrFormat','canvasFormat'])
      assert.deepEqual(a[key],b[key]);
    if(!a.energy)continue;
    assert.deepEqual(a.energy.info,b.energy.info);
    poses.push(i);
  }
  assert.equal(poses.length,6);
  const file=join(dir,'diff-'+w+'.json');
  const ref=join(dir,'reference-'+w+'.json');
  const summary=join(dir,'summary-'+w+'.json');
  if(mode==='--probe'){
    assert.ok(!existsSync(file)&&!existsSync(ref)&&!existsSync(summary),'Use a fresh directory');
    const reference=new Map(),rows=[];
    await collect(solved,(i,data)=>reference.set(i,deflateRawSync(data,{level:1})));
    await collect(derived,(i,data)=>{
      const old=inflateRawSync(reference.get(i),{maxOutputLength:w*h*12});
      reference.delete(i);
      rows.push({i,...compare(old,data,w,h)});
    });
    assert.equal(reference.size,0);assert.deepEqual(rows.map(r=>r.i),poses);
    const data={header,rows,utc:new Date().toISOString()};
    const json=JSON.stringify(data);
    assert.ok(json.length<4*1024*1024,'Unexpected density, bound the evidence before archiving');
    mkdirSync(dir,{recursive:true});
    writeFileSync(file,json+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  assert.deepEqual(data.rows.map(r=>r.i),poses);
  const rows=data.rows.map(row=>summarize(w,row,solved.q.frames[row.i],derived.q.frames[row.i]));
  const result=totals(rows);
  const examples=witness(w,h,rows,data);
  if(mode==='--probe'||mode==='--reference')writeFileSync(ref,JSON.stringify(examples)+'\n',{flag:'wx'});
  assert.deepEqual(JSON.parse(readFileSync(ref)),examples);
  const report={w,h,diff:examples.diff,rows,result,extrema:examples.points.length,identical:result.union===0};
  if(['--summary','--probe','--reference'].includes(mode))writeFileSync(summary,JSON.stringify(report)+'\n',{flag:'wx'});
  if(existsSync(summary))assert.deepEqual(JSON.parse(readFileSync(summary)),report);
  console.log(JSON.stringify(report));
  if(mode==='--require-equal'&&result.union)process.exitCode=1;
}
