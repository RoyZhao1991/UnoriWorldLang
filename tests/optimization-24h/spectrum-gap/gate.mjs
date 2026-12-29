import assert from 'node:assert/strict';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {existsSync} from 'node:fs';
export const dir=fileURLToPath(new URL('./',import.meta.url));
export const get=(key,file)=>import(pathToFileURL(join(dir,key,'tests',file+'.mjs')));
export async function gate(w,key,record=false){
  process.env.WL_PROFILE_CADENCE='64';
  const {quality,sequence}=await get(key,'mesh-relief/verify');
  const {hash,peers}=await get(key,'mesh-relief/build');
  const {resolved}=await get(key,'relief-cold/distance');
  const {pagesFor,visit}=await get(key,'relief-schedule/page');
  const folder=join(dir,'check-'+key);
  const capture=record&&!existsSync(join(folder,'quality-resolved-'+w+'.json'));
  const {summary,data}=await quality(w,capture,folder,'resolved',resolved);
  assert.ok(summary.eligible);
  const {pages,info,output}=pagesFor(w);
  assert.deepEqual(info,data.header.info);
  assert.equal(sequence.length,112);
  for(const id of peers)assert.equal(data.engines[id].work.length,5);
  return {key,w,sequence,hash,peers,pages,output,visit,data,digest:hash(data)};
}
export async function both(w,record=false){
  const a=await gate(w,'ref',record),b=await gate(w,'test',record);
  assert.deepEqual(a.sequence,b.sequence);
  for(const id of a.peers){
    const x=a.data.engines[id],y=b.data.engines[id];
    for(const field of ['device','traces','frames','work','bytes'])assert.deepEqual(x[field],y[field],id+' '+field);
    if(id!=='world')assert.equal(a.pages[id],b.pages[id]);
  }
  assert.notEqual(a.pages.world,b.pages.world);
  return {ref:a,test:b};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [mode,...args]=process.argv.slice(2);
  assert.ok(['audit','record','base'].includes(mode));
  for(const w of args.length?args.map(Number):[1920,3840]){
    assert.ok([1920,3840].includes(w));
    const pair=mode==='base'?{ref:await gate(w,'ref')}:await both(w,mode==='record');
    for(const [id,entry] of Object.entries(pair)){
      const world=entry.data.engines.world;
      console.log(w,id,entry.digest,entry.hash(world.frames),world.bytes.liveBytes);
    }
  }
}
