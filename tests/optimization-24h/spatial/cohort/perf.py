#!/usr/bin/env python3
"""Run with rebuilt archives made by replay.sh. No GPU or browser work."""
import datetime, hashlib, json, os, signal, subprocess, sys, time
from pathlib import Path
def iso():
 return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
def moment(x):
 return datetime.datetime.fromisoformat(x).timestamp()
def sha(p):
 return hashlib.sha256(p.read_bytes()).hexdigest()
def wait_until(ts):
 while ts>time.time(): time.sleep(max(0,ts-time.time()))
start=moment(os.environ['PERF_BEGIN']) if 'PERF_BEGIN' in os.environ else time.time()
stop=moment(os.environ['PERF_END']) if 'PERF_END' in os.environ else start+3600
base,env,group,meter='main-roles','main-roles-env','main-roles-group','main-roles-meter'
root=Path(os.environ.get('PERF_DEST','performance'))
root.mkdir(exist_ok=False)
manifest={'plannedStart':start,'deadline':stop,'runs':[]}
def save():
 (root/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
def timeout(n,frame): raise TimeoutError('window ended')
signal.signal(signal.SIGALRM,timeout)
def run(name,need,control,candidate,script,pairs=0,div=4,single=0,reverse=False,select='.*'):
 args=['node',script]
 if script=='cohort-bench.mjs':
  args+=['--thread']
  if reverse: args+=['--reverse']
 en={'CONTROL':control,'CANDIDATE':candidate,'SELECT':select,'REPEATS':str(pairs),'DIVISOR':str(div),'SINGLE':str(single),'WARM':'20000'}
 rec={'name':name,'args':args,'env':en,'launch':iso()}
 manifest['runs'].append(rec)
 rem=stop-time.time()
 if rem<need:
  rec['status']='insufficient window'
  print(iso(),name,'SKIP',round(rem),need,flush=True); save(); return None
 print(iso(),name,'START',round(rem),flush=True); save()
 with (root/(name+'.json')).open('w') as f,(root/(name+'.log')).open('w') as g:
  t0=time.time()
  p=subprocess.Popen(args,env={**os.environ,**en},stdout=f,stderr=g,start_new_session=True)
  signal.setitimer(signal.ITIMER_REAL,max(1,stop-time.time()))
  try: status=p.wait()
  except TimeoutError:
   os.killpg(p.pid,signal.SIGTERM)
   status=p.wait()
  finally: signal.setitimer(signal.ITIMER_REAL,0)
 rec.update(status=status,duration=time.time()-t0,end=iso())
 print(iso(),name,'DONE',status,round(rec['duration'],1),flush=True)
 if status:
  print((root/(name+'.log')).read_text()[-1200:],flush=True)
 else:
  rec['sha']=sha(root/(name+'.json'))
 save()
 return status==0
wait_until(start)
manifest['actualStart']=iso()
manifest['scripts']={p.name:sha(p) for p in Path('.').iterdir() if p.suffix in ('.patch','.py','.mjs')}
manifest['files']={str(p):sha(p) for d in (base,env,group,meter) for p in Path(d+'/src').glob('*.mjs')}
save()
fixtures=run('fixtures',6,base,meter,'cohort-fixture-check.mjs')
period=run('period',9,base,meter,'cohort-period-check.mjs')
extra=['parallel','guarded'] if fixtures else []
frequency=['period-electric-6','period-heat-6'] if period else []
def rx(labels):
 return '^('+'|'.join(labels)+')$'
def phase(name,cost,ab,pattern,loops,div,single):
 for reverse in (False,True):
  ok=run(name+('-reverse' if reverse else '-forward'),cost,*ab,'cohort-bench.mjs',loops,div,single,reverse,pattern)
  if not ok: break
allCases=['afterheat-active','charge-relay','rail-5','electric-[0-9]+','heat-[0-9]+','drift-[0-9]+','tilt-6','moving-.*']
phase('combined',98,(base,group),rx(allCases+extra+frequency),128,4,4000)
cold=['afterheat-active','charge-relay','rail-5','heat-6','electric-8']+extra[-1:]+frequency[:1]
run('cold',110,base,group,'cohort-cold.mjs',8,select=rx(cold))
selected=['rail-5','electric-6','heat-6','drift-6','moving-electric-6','moving-heat-6']
phase('guard',49,(env,group),rx(selected+extra+frequency),128,4,4000)
phase('projection',30,(base,env),rx(['rail-5','electric-6','heat-6']+extra+frequency[:1]),128,4,4000)
# Independent longer intervals, with no single-call instrumentation.
if stop-time.time()>=105:
 phase('sustained',52,(base,group),rx(selected+frequency),64,1,0)
manifest['actualEnd']=iso();save()
print(iso(),'END',flush=True)
