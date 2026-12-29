"""Diagnostic only. Build a non-shipping forced miss with the same IL shape."""
import datetime,hashlib,json,os,shutil,signal,subprocess,time
from pathlib import Path
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def timeout(*_):raise TimeoutError('measurement window ended')
signal.signal(signal.SIGALRM,timeout)
end=datetime.datetime.fromisoformat(os.environ['PERF_END']).timestamp() if 'PERF_END' in os.environ else time.time()+3600
assert end-time.time()>=155,'insufficient exclusive time left'
dest=Path('ablation');dest.mkdir()
baseline='main-roles-forced-miss';normal='main-roles-group'
shutil.copytree(normal,baseline)
subprocess.run(['git','apply','../forced-miss.patch'],cwd=baseline,check=True)
pattern=".*"
opts={'CONTROL':baseline,'CANDIDATE':normal,'SELECT':pattern,'REPEATS':'128','DIVISOR':'4','SINGLE':'4000','WARM':'20000'}
manifest={'actualStart':now(),'deadline':end,'runs':[],'scripts':{p.name:sha(p) for p in Path('.').iterdir() if p.suffix in ('.patch','.py','.mjs')},'files':{d:sha(d+'/src/cohort.mjs') for d in [baseline,normal]}}
def save():(dest/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
def run(name,args,need):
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
if run('proof',['node','ablate-check.mjs'],30):
 if run('ablation-forward',['node','cohort-bench.mjs','--thread'],67):
  run('ablation-reverse',['node','cohort-bench.mjs','--thread','--reverse'],67)
manifest['actualEnd']=now();save()
