// Check archived or newly rebuilt evidence without running the tested code.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const here=fileURLToPath(new URL('./',import.meta.url));
const root=process.argv[2]??join(here,'../../../evidence/optimization-24h/coverage');
const read=name=>JSON.parse(gunzipSync(readFileSync(join(root,name+'.json.gz'))));
const sha=name=>createHash('sha256').update(readFileSync(join(here,name))).digest('hex');
const tests=read('checks'),live=read('active');
assert.equal(live.source,sha('flow.wl'));
if(live.patch!==sha('against-gated.patch')){
  // The original unified diff had one blank context line encoded as a
  // space. Recover that byte to verify the archived capture's hash.
  const lines=readFileSync(join(here,'against-gated.patch'),'utf8').split('\n');
  assert.equal(lines[12],'');
  lines[12]=' ';
  assert.equal(live.patch,createHash('sha256').update(lines.join('\n')).digest('hex'));
}
assert.equal(tests.patch,live.patch);
assert.equal(tests.control,process.env.WL_COVERAGE_CONTROL??'1f2c43fce479498f4f224ce9f58000705e476ab051b4e008c5a2a02c6e0ae158');
assert.deepEqual(tests.observations,{'mixed-proof':{mapped:552},'mixed-missing':{mapped:480,missing:72}});
assert.deepEqual(tests.boundaries,{shaping:5,split:5,long:131073,runs:4096});
assert.ok([2,6].includes(tests.maps.length)&&tests.maps.every(x=>x.scalars===252&&x.glyphs===263));
assert.equal(tests.pages.length,20);
const ordinary=tests.pages.filter(x=>!x.fonts),extra=tests.pages.filter(x=>x.fonts&&!x.source).map(x=>x.extra);
assert.ok(ordinary.length===16&&ordinary.every(x=>!x.extra&&x.control===x.candidate));
assert.equal(live.runs.length,8);
let runs=0,body=0,caption=0,plain=0;
for(const release of [false,true]){
  const programs=live.programs.filter(x=>x.release===release);
  assert.equal(programs.length,2);assert.equal(programs[0].wasm,programs[1].wasm);
  for(const width of [1920,3840]){
    const [before,after]=live.runs.filter(r=>r.release===release&&r.width===width);
    for(const run of [before,after]){
      assert.deepEqual(run.dims,[width,width*9/16,1]);
      assert.equal(run.rows.length,8);
      runs+=run.rows.length;
    }
    for(const [i,step] of after.rows.entries()){
      const old=before.rows[i];
      for(const key of ['action','chapter','text','display','fonts'])assert.deepEqual(step[key],old[key]);
      assert.equal(old.issues.length,0);
      const weight=[3,4,5].includes(i)?550:500;
      assert.equal(step.chapter,weight===500?'first':'second');
      const missing=[1,2,4,6].includes(i);
      assert.deepEqual(step.glyphs.map(r=>r.glyphs[0].status),
        [missing?'missing':'mapped','missing','fallback','unknown','unknown']);
      const faces=step.fonts;
      assert.equal(step.plain.text,old.plain.text);assert.equal(step.plain.text,step.text);
      assert.equal(step.plain.row.kind,'binding');
      assert.equal(step.plain.row.weight,400);assert.equal(step.plain.row.faceWeight,500);
      assert.equal(step.plain.issues.length,[1,2,3,4,6].includes(i)?1:0);
      assert.deepEqual(step.plain.row.bindings,['values.label']);
      assert.equal(step.plain.issues.length,faces.plain.every(f=>f.isCustomFont)?0:1);
      plain+=step.plain.issues.length;
      assert.ok(faces.caption.length>0&&faces.caption.every(f=>missing?!f.isCustomFont:
        f.isCustomFont&&f.postScriptName==='UnoriSans02-'+(weight===500?'B':'C')));
      assert.ok(faces.extra.length>0&&faces.extra.every(f=>f.isCustomFont&&f.postScriptName==='UnoriSans02-C'));
      assert.deepEqual(step.issues.map(d=>d.run).sort(),missing?['body','caption']:['body']);
      for(const d of step.issues){
        assert.equal(d.weight,weight);assert.equal(d.faceWeight,weight);
        assert.equal(d.object,'reading');assert.equal(d.platformFallback,'unverified');
        assert.deepEqual(d.bindings,d.run==='caption'?['values.label']:[]);
        assert.deepEqual(d.missing,[d.run==='caption'?step.text:'光']);
        if(d.run==='caption')caption++;else body++;
      }
    }
  }
}
assert.deepEqual([runs,body,caption,plain],[64,32,16,20]);
console.log({probe:tests.probe,oracleFormats:tests.maps.length,ordinary:ordinary.length,extra,steps:runs,body,caption,plain});
