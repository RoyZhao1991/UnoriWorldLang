"""Longer intervals and isolated fresh processes for the projection-only patch."""
import datetime,hashlib,json,os,signal,subprocess,time
from pathlib import Path
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def timeout(*_):raise TimeoutError('measurement window ended')
signal.signal(signal.SIGALRM,timeout)
end=datetime.datetime.fromisoformat(os.environ['PERF_END']).timestamp() if 'PERF_END' in os.environ else time.time()+3600
assert end-time.time()>=135,'insufficient exclusive time left'
dest=Path('projection-only');dest.mkdir()
base='main-roles';env='main-roles-env'
manifest={'actualStart':now(),'deadline':end,'runs':[],'scripts':{p.name:sha(p) for p in Path('.').iterdir() if p.suffix in ('.patch','.py','.mjs')},'files':{str(p):sha(p) for d in (base,env) for p in Path(d+'/src').glob('*.mjs')}}
def save():(dest/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
def run(name,args,need,select,rounds):
 opts={'CONTROL':base,'CANDIDATE':env,'SELECT':select,'REPEATS':str(rounds),'DIVISOR':'1','SINGLE':'16000','WARM':'40000'}
 rec={'name':name,'args':args,'env':opts,'launch':now()}
 manifest['runs'].append(rec)
 if end-time.time()<need:
  rec['status']='insufficient window';save();return False
 print(now(),name,'START',round(end-time.time()),flush=True);save()
 t=time.time()
 with (dest/(name+'.json')).open('w') as out,(dest/(name+'.log')).open('w') as err:
  p=subprocess.Popen(args,env={**os.environ,**opts},stdout=out,stderr=err,start_new_session=True)
  signal.setitimer(signal.ITIMER_REAL,max(1,end-time.time()))
  try:status=p.wait()
  except TimeoutError:
   os.killpg(p.pid,signal.SIGTERM);status=p.wait()
  finally:signal.setitimer(signal.ITIMER_REAL,0)
 rec.update(status=status,duration=time.time()-t,end=now(),sha=sha(dest/(name+'.json')))
 print(now(),name,'DONE',status,round(rec['duration'],1),flush=True);save()
 return status==0
hot='^(parallel|guarded)$'
cold='^(parallel|guarded|afterheat-active|charge-relay|rail-5|electric-6|heat-6|period-electric-6)$'
if run('projection-forward',['node','cohort-bench.mjs','--thread'],32,hot,512):
 run('projection-reverse',['node','cohort-bench.mjs','--thread','--reverse'],32,hot,512)
run('cold',['node','cohort-cold.mjs'],89,cold,16)
manifest['actualEnd']=now();save()
