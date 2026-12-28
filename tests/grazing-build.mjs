import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {toolchain,read} from './architecture-build.mjs';
import {dielectric} from '../src/medium-optics.mjs';
import {interfaceWGSL} from './archive-optics.mjs';
import {ROOT,overlay} from './util.mjs';
import {file,names} from './architecture-replay.mjs';
const live=await toolchain(ROOT,{historical:false}),baseline=read('compiled').records;
const path=join(ROOT,'evidence/grazing/builds.json');
const records={},summary={unchanged:0,raster:0,both:0,migrations:0};
for(const [name,versions] of Object.entries(baseline)){
  const record=records[name]={};
  for(const release of [false,true]){
    const kind=release?'release':'debug',old=versions[kind];
    const {info,c}=live.build(name,release);
    record[kind]=info;
    assert.equal(info.source,old.source);
    assert.equal(info.vertex,old.vertex);
    const body=c.wgsl??'';
    assert.ok(!body.includes(interfaceWGSL));
    const primary=body.includes(dielectric);
    const secondary=!!c.meta.rayDeep;
    if(secondary&&!release)assert.ok(c.meta.rayShader.includes(dielectric));
    assert.equal(info.raster!==old.raster,primary);
    assert.equal(info.reflected!==old.reflected,secondary);
    if(primary||secondary){
      assert.notEqual(info.page,old.page);
      summary[secondary?'both':'raster']++;
    }else{
      assert.deepEqual(info,old);
      summary.unchanged++;
    }
    if(names.some(n=>name===file(n))){
      const full=join(ROOT,name);
      const source=readFileSync(full,'utf8');
      const edit=source.replace(/reflection:1\.0,rayMaterials:true,(?:rayMedia:true,)?/,'reflection:"scene",');
      assert.notEqual(source,edit);
      const after=live.build(name,release,{readFile:overlay({[full]:edit})});
      for(const k of ['wasm','raster','reflected','vertex','page','bytes'])assert.equal(after.info[k],info[k]);
      summary.migrations++;
    }
  }
}
assert.equal(Object.keys(records).length,54);assert.equal(summary.migrations,10);
if(process.argv[2]==='record')writeFileSync(path,JSON.stringify({summary,records})+'\n');
else assert.deepEqual({summary,records},JSON.parse(readFileSync(path)));
console.log(JSON.stringify(summary));
