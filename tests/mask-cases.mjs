// Replay all pairs of discrete four-sample coverages, both depth orders,
// flat vs procedural input, with and without the intervening blend film.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {maskBuild} from './mask-cost.mjs';
import {openPages} from './scatter-beam.mjs';
import {replay} from './beam-cost.mjs';

export function maskCases(){
  const cases=[];
  for(let mode=0;mode<8;mode++){
    const inputs=[];
    for(let i=0;i<=4;i++)for(let j=0;j<=4;j++)inputs.push({coral:i/4,teal:j/4,violet:.3});
    cases.push({waves:!(mode&1),swap:!!(mode&2),film:!(mode&4),inputs});
  }
  return cases;
}

export function verifyCases(data,info){
  assert.deepEqual(data.info,info);
  assert.deepEqual(data.cases,maskCases());
  assert.equal(data.images.separate.length,200);
  for(const k of ['ranked','single'])assert.deepEqual(data.images[k],data.images.separate);
  const distinct={};
  for(const field of ['rgba','hdr']){
    const list=data.images.separate.map(x=>x[field]);
    for(const hash of list)assert.match(hash,/^[0-9a-f]{64}$/);
    distinct[field]=new Set(list).size;
    assert.ok(distinct[field]>80);
  }
  return distinct;
}

export async function runCases(){
  const a=maskBuild(),b=maskBuild(true);
  const pages={separate:a.pages.separate,ranked:a.pages.grouped,single:b.pages.grouped};
  const info={separate:a.info.separate,ranked:a.info.grouped,single:b.info.grouped};
  const cases=maskCases(),images={};
  await openPages(320,pages,async open=>{
    for(const k of Object.keys(pages))images[k]=await open(k,async p=>{
      const images=[];
      let previous=cases[0];
      for(const row of cases){
        for(const [field,code] of [['waves','KeyM'],['swap','Space'],['film','KeyB']]){
          if(previous[field]===row[field])continue;
          await p.key(code,true);await p.key(code,false);
        }
        previous=row;
        const records=await p.ev('('+async function(inputs,sample){
          const results=[];
          for(const data of inputs){
            wl.io.write(data);
            results.push(await sample(1,320,180));
          }
          return results;
        }+')('+JSON.stringify(row.inputs)+','+replay+')',60000);
        images.push(...records);
      }
      return images;
    });
  });
  return {info,cases,images};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const data=await runCases();
  console.log(JSON.stringify(data,null,2));
  console.error(verifyCases(data,data.info));
}
