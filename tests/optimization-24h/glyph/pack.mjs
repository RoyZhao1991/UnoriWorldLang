// Each row stores a digest as a reference to the exact 1,300 x 35 matrix.
// Re-expand and verify all original JSON bytes before archiving.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

const hash=b=>createHash('sha256').update(b).digest('hex');
export const read=file=>JSON.parse(gunzipSync(readFileSync(file)));
export const load=archive=>archive.runs.map(({data,sha256})=>{
  const row={...data,outputs:archive.matrices[data.outputs]};
  assert.equal(hash(JSON.stringify(row)),sha256,'cannot recover raw JSON at '+row.utc);
  return row;
});
const pack=prefix=>{
  const archive={runs:[],matrices:{}};
  for(let round=0;round<Number(process.env.WL_ROUNDS??4);round++)for(const width of [1920,3840])for(const id of ['base','next']){
    const bytes=readFileSync(prefix+'-'+round+'-'+width+'-'+id+'.json.gz');
    const raw=gunzipSync(bytes),data=JSON.parse(raw);
    assert.deepEqual([data.round,data.width,data.id],[round,width,id]);
    const digest=hash(JSON.stringify(data.outputs));
    archive.matrices[digest]??=data.outputs;
    data.outputs=digest;
    archive.runs.push({sha256:hash(raw),gzipSha256:hash(bytes),data});
  }
  load(archive);
  return archive;
};
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [prefix,file]=process.argv.slice(2);
  writeFileSync(file,gzipSync(JSON.stringify(pack(prefix)),{level:9}),{flag:'wx'});
  console.log(load(read(file)).length+' original JSON files recovered');
}
