const now=()=>Number(process.hrtime.bigint())/1e6;
const begin=now(),[name,variant]=process.argv.slice(2);
const mark=process.threadCpuUsage();
const {execution}=await import('./laws.mjs');
const {drift}=await import('./network.mjs');
const {example,sha}=await import('./base/tests/optimization-24h/spatial/harness.mjs');
const program=name==='motion'?drift(0):example(name);
const loaded=now(),p=execution(program,variant),built=now();
if(name==='motion')p.write({churn:true});
const go=now();p.w.X.tick();const done=now();
const cpu=process.threadCpuUsage(mark);
if(p.status())throw Error('failed first step');
console.log(JSON.stringify({utc:new Date(),name,variant,load:loaded-begin,build:built-loaded,compile:p.info.compileMs,tick:done-go,total:done-begin,cpu:(cpu.user+cpu.system)/1000,
standard:p.info.standardSha,bytes:p.info.standardBytes,state:sha(p.state),rss:process.resourceUsage().maxRSS,mem:p.info.memory,src:p.info.srcSha}));
