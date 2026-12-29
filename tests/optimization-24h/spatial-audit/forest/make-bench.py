from pathlib import Path
src=Path('../cohort-package/cohort-bench.mjs').read_text()
start=src.index("import {same")
end=src.index('const profile=')
src=src[:start]+"""import {same,sha,build,example,sourceId} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/harness.mjs';
import {line,drifting} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/cases.mjs';
import {compile as compiler} from './candidate/src/compile.mjs';
import {loadavg} from 'node:os';
const hashes=[sourceId(),sourceId('candidate')];
const info=p=>p.info;
const pair=(program,opts,reverse)=>{
 const duo=[];
 for(const j of reverse?[1,0]:[0,1])duo[j]=build(program,j?{compiler}:opts);
 assert.deepEqual(duo[0].info.scratchWords,duo[1].info.scratchWords);
 if(!duo[1].info.plan?.forest)assert.equal(duo[0].info.standardSha,duo[1].info.standardSha);
 same(duo);
 return duo;
};
function workloads(){
 const items=[];
 const worlds=(label,text,n,modes=[{churn:false},{churn:true}])=>items.push({label,n,program:{text},modes});
 items.push({label:'afterheat-active',program:example('afterheat-active'),n:2,modes:[{spin:true}]});
 worlds('ordinary-5',line(5),5,[{churn:true}]);
 for(const n of [6,8,10]){
   worlds('drift-'+n,drifting(n),n);
 }
 for(const n of [6,10]){
   const dense=drifting(n).replace('  probe flow1','  override (b0,b'+(n-1)+')=author\\n  override (b1,b'+(n-2)+')=author\\n  probe flow1');
   worlds('bridge-'+n,dense,n,[{churn:true,mode:2,boost:.625}]);
 }
 for(const n of [6,8,10])worlds('heat-'+n,drifting(n,{heat:true}),n,[{churn:true}]);
 return items;
}
"""+src[end:]
src=src.replace("const projects=[process.env.CONTROL,process.env.CANDIDATE];","const projects=['../cohort-portable-proof/main-roles','candidate'];")
src=src.replace("cohort.mjs","forest.mjs")
src=src.replace("map(r=>p.w.i32[r.base>>2]);","map(r=>p.w.i32[r.base>>2]).concat(p.counters());")
src=src.replace("const duo=pair(program,{},reverse);","const at=new Date(),load=loadavg(),duo=pair(program,{},reverse);")
src=src.replace("const count=n?Math.ceil((expensive?9e3:1.6e5)/(n*divisor)):40000/divisor;", "const count=n?Math.ceil((expensive?1.5e4:8e4)/(n*divisor)):40000/divisor;")
src=src.replace('trials.push({controls,start,end,raw,cpu,count,ns,ratio','trials.push({controls,utcEnd:new Date(),loadEnd:loadavg(),start,end,raw,cpu,count,ns,ratio')
src=src.replace('out.cases.push({label,builds','out.cases.push({at,load,label,builds')
src=src[:src.index('for(const item of [...synthetic')] + """for(const item of workloads())if(!filter||filter.test(item.label))test(item);
console.log(JSON.stringify({...out,utcEnd:new Date(),peakRssKiB:process.resourceUsage().maxRSS}));
"""
Path('measure.mjs').write_text(src)
