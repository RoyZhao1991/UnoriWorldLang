// Deduplicate equal nominal coverage across weights. Only trusted numeric
// intervals and fixed diagnostic states may be embedded. Never ship bytes,
// URLs, user family strings or compiler code in the diagnostic helper.
import {fontMap} from './font-map.mjs';
export function packageCoverage(fonts){
  const maps=[],ids=[],source=new Map(),table=new Map();
  const limit=128*1024;
  let used=0;
  for(const face of fonts){
    const src=face.src;
    if(!source.has(src)){
      const base=typeof src==='string'&&src.length<45*1024*1024&&src.match(/^data:font\/(?:ttf|woff2?);base64,([a-zA-Z0-9+/]+={0,2})$/);
      let info=fontMap(base&&base[1].length%4===0?Buffer.from(base[1],'base64'):null);
      if(info.status==='known'){
        const count=info.tables.reduce((n,t)=>n+t.ranges.length,0);
        info=count>8192?{status:'unknown',reason:'inspection-budget'}:{status:'known',tables:info.tables};
      }
      let json=JSON.stringify(info);
      if(!table.has(json)&&used+json.length>limit){
        info={status:'unknown',reason:'inspection-budget'};
        json=JSON.stringify(info);
      }
      if(!table.has(json)){
        table.set(json,maps.length);maps.push(info);used+=json.length;
      }
      source.set(src,table.get(json));
    }
    ids.push(source.get(src));
  }
  return {ids,maps};
}
