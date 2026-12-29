"""Restore private experiments from committed sources, with no checkout edits."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
COHORT=HERE.parent/'spatial/cohort'
EVIDENCE=ROOT/'evidence/optimization-24h/spatial-audit'
EARLY='1d790f27cf7c3d3b9ba70712fc76aa953e030c7a'
LATE='4135aaf71c1894cc0500a71eb1d86d36dca055e6'
GROUPS=('forest','pivot','axis')
BASE=Path('cohort-portable-proof/main-roles')

def check(cond,label):
    if not cond: raise ValueError(label)

def read(group):
    raw=gzip.decompress((EVIDENCE/(group+'.json.gz')).read_bytes())
    expected=json.loads((EVIDENCE/'sha256.json').read_text())[group]
    check(hashlib.sha256(raw).hexdigest()==expected,group+' integrity')
    return json.loads(raw)

def archive(where,rev,paths):
    where.mkdir(parents=True)
    files=['src','lib','runtime','verify','wl.mjs','LICENSE','NOTICE','tests/util.mjs',
        'examples/afterheat-active','examples/charge-relay']
    data=subprocess.check_output(['git','archive',rev,*files,*paths],cwd=ROOT)
    subprocess.run(['tar','-xf','-','-C',str(where)],input=data,check=True)

def prepare(work,groups):
    if 'axis' in groups:
        d=work/'axis'
        shutil.copytree(HERE/'axis',d)
        archive(d/'base',LATE,['tests/spatial-gpu.wl','tests/spatial-library','examples/heat-contact',
            *['tests/optimization-24h/spatial/'+p for p in ['audit.mjs','oracle.mjs','harness.mjs','bus.wl','cases.mjs']]])
        subprocess.run([sys.executable,'loop.py'],cwd=d,check=True)
    if set(groups)&{'forest','pivot'}:
        d=work/'forest'
        shutil.copytree(HERE/'forest',d)
        archive(work/BASE,EARLY,['tests/optimization-24h/spatial'])
        # Reuse the exact, previously committed test loop. No second copy.
        shared=work/'cohort-package'
        shared.mkdir()
        for name,original in json.loads((COHORT/'harness.json').read_text()).items():
            path=work/BASE/'tests/optimization-24h/spatial'/(original+'.mjs')
            shutil.copyfile(path,shared/(name+'.mjs'))
        subprocess.run(['git','apply','--unidiff-zero',str(COHORT/'harness.patch')],cwd=shared,check=True)
        scripts=[['make-bench.py'],['preflight.py']]
        if 'forest' in groups:scripts.extend([['develop.py'],['develop.py','--witness'],['ablation.py']])
        if 'pivot' in groups:scripts.append(['pivot.py'])
        for cmd in scripts:subprocess.run([sys.executable,*cmd],cwd=d,check=True)

def stable(v):
    # Custom Wasm metadata can include source locations in the temporary
    # checkout. Preserve standard section hashes and physical observations.
    if isinstance(v,dict):
        return {k:stable(x) for k,x in v.items() if k not in ('utc','wasmBytes','wasm')}
    if isinstance(v,list):return [stable(x) for x in v]
    return v

def replay(work,group,quick):
    d=work/('axis' if group=='axis' else 'forest')
    proof=read(group)['proof']
    def run(name,key,*args):
        text=subprocess.check_output(['node',name+'.mjs',*args],cwd=d,text=True)
        old=proof[key]
        result=[json.loads(x) for x in text.splitlines()] if isinstance(old,list) and key!='dynamic' else json.loads(text)
        check(stable(result)==stable(old),group+' '+key+' output mismatch')
        print(group,key,'ok',flush=True)
    if group=='axis':
        run('proof','proof')
        run('ftz','ftz')
        if not quick:run('network','network')
        return
    prefix='pivot-' if group=='pivot' else ''
    run(prefix+'structure','structure')
    run(prefix+'crossing','crossing')
    if not quick:
        if not prefix:run('dynamic','dynamic')
        for mode in ('normal','core','unusual'):run(prefix+'audit',mode,mode)

# Each pair of processes ran the same sequence, with opposite starting
# order. Keep different batch lengths separate. Histograms contain all
# rounded instrumented durations and are independent of timed throughput.
PAIRS={
    'forest':[('forward','reverse',13),('extended-r','extended-f',13),('abl-f','abl-r',11)],
    'pivot':[('pivot-f','pivot-r',18)],
    'axis':[(v+'-f',v+'-r',16 if v.startswith('loop-') else 24)
            for v in ('nested','reuse','loop-nested','loop-reuse')]
}

def normalize(run,group):
    for case in run['cases']:
        if group=='axis':
            yield case['label'],case,case['ns'],(case['before'],case['after'],case['extra'])
        else:
            for trial in case['trials']:
                controls=trial['controls']
                suffix=('/changing' if controls['churn'] else '/warm') if 'churn' in controls else ''
                check(trial['start'][0]==trial['start'][1] and trial['end'][0]==trial['end'][1],
                      'cache count mismatch')
                yield (case['label']+suffix,trial,[x['bins'] for x in trial['calls']],
                       (trial['stateSha'],trial['finalSha'],controls))

def percentiles(hist,total):
    from collections import Counter
    from math import ceil
    d=Counter()
    for pairs in hist:
        for ns,n in pairs:d[ns]+=n
    check(sum(d.values())==total,'incomplete single-call samples')
    def select(p):
        want=ceil(p*total)
        for value in sorted(d):
            want-=d[value]
            if want<=0:return value
    return [select(p) for p in (.50,.95,.99)]

def summarize(group):
    from statistics import median
    d=read(group)
    results={}
    for first,second,count in PAIRS[group]:
        a,b=[d['trials'][k] for k in [first,second]]
        for key in ['repeats','warm','single','programs' if group=='axis' else 'compiler']:
            check(a[key]==b[key],group+' '+key)
        rows=[]
        for one,two in zip(normalize(a,group),normalize(b,group),strict=True):
            name,x,h1,meta=one
            label,y,h2,other=two
            check((name,meta,x['count'])==(label,other,y['count']),name+' mismatch')
            raw=[x['raw'][j]+y['raw'][j] for j in (0,1)]
            cpu=[x['cpu'][j]+y['cpu'][j] for j in (0,1)]
            check(all(len(v)==2*a['repeats'] for v in raw+cpu),name+' incomplete batch')
            ratios=[u/v for u,v in zip(*raw)]
            mid=median(ratios)
            ns=[percentiles([h1[j],h2[j]],a['single']+b['single']) for j in (0,1)]
            rows.append(dict(name=name,pairs=len(ratios),wins=sum(v>1 for v in ratios),
                ticks=x['count'],median=mid,thread=sum(cpu[0])/sum(cpu[1]),
                elapsed=sum(raw[0])/sum(raw[1]),ns=ns,perProcess=[
                    median([u/v for u,v in zip(*r['raw'])]) for r in [x,y]]))
        check(len(rows)==count,first+' incomplete group')
        results[first]=rows
    cold={}
    check(len(d['cold'])==48,'cold count')
    for name in sorted({row['name'] for row in d['cold']}):
        samples=[r for r in d['cold'] if r['name']==name]
        if group=='axis':
            control=lambda r:r['variant']=='old'
            items=['src','state','mem']
            first='tick'
        else:
            control=lambda r:r['root']==BASE.as_posix() or r['root']=='../'+BASE.as_posix()
            items=['source','state','memory']
            first='first'
        old=[r for r in samples if control(r)]
        new=[r for r in samples if not control(r)]
        check(len(old)==len(new)==8,name+' cold pairs')
        for x,y in zip(old,new):
            check(all(x[k]==y[k] for k in items),name+' cold output')
        cold[name]={k:median(u[k]/v[k] for u,v in zip(old,new))
                    for k in ['elapsed','build',first,'cpu','rss']}
    return {'paired':results,'cold':cold}

def rerun(work,group,arm):
    data=read(group)
    if arm=='cold':
        from time import perf_counter
        cwd=work/('axis' if group=='axis' else 'forest')
        for prior in data['cold']:
            if group=='axis':
                args=[prior['name'],prior['variant']]
                keys=['src','standard','mem','state']
                index='round'
            else:
                args=[prior['root'],prior['name']]
                keys=['source','artifact','memory','state']
                index='iteration'
            load=os.getloadavg() if hasattr(os,'getloadavg') else None
            start=perf_counter()
            sample=json.loads(subprocess.check_output(['node','cold.mjs',*args],cwd=cwd))
            sample.update(elapsed=1000*(perf_counter()-start),load=load)
            sample[index]=prior[index]
            check(all(prior[k]==sample[k] for k in keys),'cold artifact or state mismatch')
            print(json.dumps(sample),flush=True)
        return
    check(arm in data['trials'],'select a measured arm from '+', '.join(data['trials']))
    settings=data['trials'][arm]
    if group=='axis':
        cwd=work/'axis'
        script='loop-bench.mjs' if arm.startswith('loop-') else 'measure.mjs'
        extra={'CANDIDATE':settings['variant']}
        options=['--reverse'] if settings['reverse'] else []
        preflight=[script,'--check']
    else:
        cwd=work/'forest'
        prefix='pivot-' if group=='pivot' else ''
        suffix='-ablation' if arm.startswith('abl-') else ''
        script=prefix+'measure'+suffix+'.mjs'
        preflight=[prefix+'preflight'+suffix+'.mjs','--thread']
        extra={s.upper():str(settings[s]) for s in ('repeats','single','divisor','warm')}
        options=['--thread']+(['--reverse'] if arm=='reverse' or arm.endswith('-r') else [])
    env={**os.environ,**extra}
    for name in ('JOURNAL','SELECT'):env.pop(name,None)
    subprocess.run(['node',*preflight],cwd=cwd,env=env,check=True,stdout=subprocess.DEVNULL)
    subprocess.run(['node',script,*options],cwd=cwd,env=env,check=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('mode',choices=['verify','quick','replay','bench'])
    p.add_argument('--group',choices=GROUPS)
    p.add_argument('--arm',help='recorded process name, such as nested-f')
    p.add_argument('--json',action='store_true')
    args=p.parse_args()
    groups=[args.group] if args.group else GROUPS
    if args.mode=='verify':
        result={k:summarize(k) for k in groups}
        if args.json:print(json.dumps(result,ensure_ascii=False))
        else:
            for g,d in result.items():
                for key,rows in d['paired'].items():
                    print(g,key,len(rows),'cases',sum(row['pairs'] for row in rows),'pairs')
                print(g,len(d['cold']),'cold workloads')
        return
    if args.mode=='bench' and not (args.arm and args.group):p.error('bench requires --group and --arm')
    with TemporaryDirectory(prefix='spatial-audit-') as folder:
        work=Path(folder)
        prepare(work,groups)
        if args.mode=='bench':rerun(work,args.group,args.arm)
        else:
            for g in groups:replay(work,g,args.mode=='quick')

if __name__=='__main__':main()
