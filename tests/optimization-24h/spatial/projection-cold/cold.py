#!/usr/bin/env python3
"""Fixed-path fresh-process CPU comparison. No compiler-shared workers."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import signal
import subprocess
import time

ROOT=Path(__file__).resolve().parent
FROZEN=ROOT.parent/'cohort-portable-proof'
SNAPSHOT=FROZEN/'main-roles'
ENV=FROZEN/'main-roles-env'
TARGETS=['lower.mjs','opt.mjs','shared-keys.mjs']
# Four-row Williams design, with D indistinguishable from A at execution.
# Raw labels never go to the worker. The next epoch mirrors each row.
DESIGN=['ABDC','BCAD','CDBA','DACB']
SCENES=['heat-6','rail-5','electric-6','afterheat-active','pure','guarded','parallel','charge-relay']
EXTRA=['scalar-work','scalar-value','scalar-check','period-electric-6']
def stamp():return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
def digest(b):return hashlib.sha256(b).hexdigest()
def safe_env():
    omit={'NODE_OPTIONS','NODE_COMPILE_CACHE','NODE_DISABLE_COMPILE_CACHE','NODE_V8_COVERAGE','NODE_DEBUG','V8_OPTIONS'}
    return {k:v for k,v in os.environ.items() if k not in omit}
def fail_timeout(*args):raise TimeoutError('exclusive slot exhausted')
def must(cond,detail):
    if not cond:raise AssertionError(detail)

def prepare(run):
    active=run/'active'
    for name in ['src','lib','runtime','verify','examples']:
        shutil.copytree(SNAPSHOT/name,active/name)
    for name in ['LICENSE','NOTICE','wl.mjs']:
        shutil.copyfile(SNAPSHOT/name,active/name)
    def sources(tree):return {name:(tree/'src'/name).read_bytes() for name in TARGETS}
    activeSrc=active/'src'
    (activeSrc/'shared-keys.mjs').write_bytes((ENV/'src/shared-keys.mjs').read_bytes())
    subprocess.run(['git','apply','--recount',str(ROOT/'gate.patch')],cwd=active,check=True)
    variants={'A':sources(SNAPSHOT),'B':sources(ENV),'D':sources(SNAPSHOT)}
    variants['C']={**variants['B'],'shared-keys.mjs':(activeSrc/'shared-keys.mjs').read_bytes()}
    files=[f for f in (SNAPSHOT/'src').glob('*.mjs') if f.name not in TARGETS]
    for f in files:must(f.read_bytes()==(ENV/'src'/f.name).read_bytes(),f.name)
    return variants

def check(label,by):
    a,b,c,d=[by[x] for x in 'ABCD']
    must(a['sha']==d['sha'],('sham reload',label))
    for attr in ['flags','version']:
        must(len({r[attr] for r in by.values()})==1,(attr,label))
    for key in ['stdin','wgsl','state']:
        must(len({r['sha'][key] for r in by.values()})==1,(key,label))
    if label in SCENES and label not in ['parallel','guarded'] or label=='period-electric-6':
        for name,q in by.items():
            must(q['sha']['standard']==a['sha']['standard'],('executable mismatch',label,name))
            must(q['sha']['wasm']==a['sha']['wasm'],('metadata mismatch',label,name))
        must(not c['structure']['projections'],('unexpected reuse',label))
        if a['structure']['calls']:must(b['structure']['projections'],('no positive original proof',label))
    else:
        must(c['sha']['standard']==b['sha']['standard'],('lost reuse',label))
        must(c['structure']['projections'],('expected projection',label))
        if label in ('scalar-work','parallel','scalar-check'):
            must(c['structure']['projections']==b['structure']['projections'],('unnecessary fallback',label))
        if label in ('scalar-value','guarded','scalar-return'):
            must(len(c['structure']['projections'])<len(b['structure']['projections']),('scalar selector',label))

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path)
    parser.add_argument('--blocks',type=int,default=0)
    parser.add_argument('--labels',nargs='+')
    parser.add_argument('--until')
    args=parser.parse_args()
    verify=args.blocks==0
    must(verify or args.blocks%4==0,'blocks should be a multiple of four')
    run=args.out.resolve()
    run.mkdir()
    variants=prepare(run)
    corpus=json.loads(subprocess.check_output(['node',str(ROOT/'inputs.mjs')],cwd=FROZEN,env={**safe_env(),'CONTROL':'main-roles','CANDIDATE':'main-roles-env'}))
    labels=args.labels or (SCENES+EXTRA if verify else SCENES)
    packets={k:json.dumps(corpus[k],ensure_ascii=False,separators=(',',':')).encode() for k in labels}
    plan={'utcStart':stamp(),'version':'1d790f27cf7c3d3b9ba70712fc76aa953e030c7a',
      'os':platform.platform(),'arch':platform.machine(),'blocks':args.blocks,
      'mode':'functional' if verify else 'cold','labels':labels,'design':DESIGN,
      'sources':{v:{n:digest(src) for n,src in files.items()} for v,files in variants.items()},
      'packets':{name:digest(data) for name,data in packets.items()},
      'scripts':{p.name:digest(p.read_bytes()) for p in ROOT.iterdir() if p.is_file()}}
    (run/'plan.json').write_text(json.dumps(plan,indent=2)+'\n')
    if args.until:
        signal.signal(signal.SIGALRM,fail_timeout)
        until=datetime.datetime.fromisoformat(args.until).timestamp()
        signal.setitimer(signal.ITIMER_REAL,max(.1,until-time.time()))
    counter=0
    with (run/'samples.jsonl').open('x') as stream:
      for i in range(max(1,args.blocks)):
        order=labels[i%len(labels):]+labels[:i%len(labels)]
        if (i//len(labels))%2:order=order[::-1]
        for label in order:
            by={}
            # The sequence depends only on the input identity and block.
            seq=DESIGN[(i+labels.index(label))%4]
            if (i//4)%2:seq=seq[::-1]
            for pos,name in enumerate(seq):
                for target in TARGETS:
                    f=run/'active/src'/target
                    f.write_bytes(variants[name][target])
                for target in TARGETS:
                    must((run/'active/src'/target).read_bytes()==variants[name][target],target)
                t=time.perf_counter()
                child=subprocess.Popen(['node',str(ROOT/'worker.mjs')],cwd=run,env=safe_env(),
                  stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
                try:out,err=child.communicate(packets[label])
                except TimeoutError:
                    child.terminate();child.wait();raise
                ms=(time.perf_counter()-t)*1000
                if child.returncode:raise RuntimeError((label,name,err.decode()[:1000]))
                p=json.loads(out)
                if verify:
                    for metric in ['wall','thread','resource','compiler']:p.pop(metric)
                else:p['elapsedMs']=ms
                by[name]=p
                stream.write(json.dumps(dict(label=label,arm=name,block=i,ordinal=counter,position=pos,**p),separators=(',',':'))+'\n')
                stream.flush()
                counter+=1
            check(label,by)
            if verify:print(label,'projection counts', [len(by[a]['structure']['projections']) for a in 'ABCD'],flush=True)
        print(stamp(),'block',i+1,'samples',counter,flush=True)
    plan.update(utcEnd=stamp(),samples=counter,digest=digest((run/'samples.jsonl').read_bytes()))
    (run/'plan.json').write_text(json.dumps(plan,indent=2)+'\n')
    shutil.rmtree(run/'active')
if __name__=='__main__':main()
