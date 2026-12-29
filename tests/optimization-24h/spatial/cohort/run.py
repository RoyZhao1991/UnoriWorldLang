"""Recover the exact, private workloads and compiler variants without changing a checkout."""
import argparse
from difflib import unified_diff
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
ROOT=HERE.parents[3]
EVIDENCE=ROOT/'evidence/optimization-24h/spatial/cohort'
REV='1d790f27cf7c3d3b9ba70712fc76aa953e030c7a'
BASE='main-roles'
ENV=BASE+'-env'
GROUP=BASE+'-group'
METER=BASE+'-meter'
MISS=BASE+'-forced-miss'
SETS=('performance','ablation','projection-only')

def check(actual,expected,label):
    if actual!=expected:
        raise ValueError(f'{label} differs from the archived experiment')

def patch(directory,file):
    subprocess.run(['git','apply','--unidiff-zero',str(file.resolve())],cwd=directory,check=True)

def diff(a,b):
    lines=[]
    for name in ('cohort','lower','opt','shared-keys'):
        path='src/'+name+'.mjs'
        src=a/path
        dst=b/path
        if not dst.exists():continue
        lines.extend(unified_diff(src.read_text().splitlines(True) if src.exists() else [],
            dst.read_text().splitlines(True),'a/'+path if src.exists() else '/dev/null','b/'+path))
    return ''.join(lines)

def prepare(work):
    base=work/BASE
    base.mkdir()
    paths=['src','lib','runtime','verify','wl.mjs','LICENSE','NOTICE','tests/util.mjs',
           'tests/network-roles24.test.mjs','tests/optimization-24h/spatial','tests/transient-charge',
           'tests/spatial-library','examples/afterheat-active','examples/charge-relay','examples/shore-power']
    blob=subprocess.check_output(['git','archive',REV,*paths],cwd=ROOT)
    subprocess.run(['tar','-xf','-','-C',str(base)],input=blob,check=True)
    harness=base/'tests/optimization-24h/spatial'
    for name,old in json.loads((HERE/'harness.json').read_text()).items():
        shutil.copyfile(harness/(old+'.mjs'),work/(name+'.mjs'))
    patch(work,HERE/'harness.patch')
    for ext in ('*.mjs','*.py','forced-miss.patch'):
        for f in HERE.glob(ext):
            if f.name!='run.py':shutil.copyfile(f,work/f.name)
    shutil.copytree(harness/'environment/parallel',work/'environment-source')
    shutil.copytree(HERE/'cohort-source',work/'cohort-source')
    # Reuse the original projection proof. Recreate unified diffs only to
    # check initial script fingerprints, never to maintain duplicate patches.
    for a,b,f in ((BASE,ENV,harness/'environment/projection.patch'),
                  (ENV,GROUP,HERE/'cohort.patch'),(GROUP,METER,HERE/'witness.patch')):
        shutil.copytree(work/a,work/b)
        patch(work/b,f)
    for name,a,b in [('projection',BASE,ENV),('cohort',ENV,GROUP),('combined',BASE,GROUP),('witness',GROUP,METER)]:
        (work/(name+'.patch')).write_text(diff(work/a,work/b))

def verify(work):
    shutil.copytree(work/GROUP,work/MISS)
    patch(work/MISS,HERE/'forced-miss.patch')
    for label in SETS:
        source=EVIDENCE/label
        data=json.loads((source/'manifest.json').read_text())
        for name,digest in data['scripts'].items():
            raw=(work/name).read_bytes()
            if label=='performance' and name=='perf-report.py':
                # The first pass predated the additional forced-miss report.
                raw=raw.replace(b"'sustained','ablation'",b"'sustained'")
            check(hashlib.sha256(raw).hexdigest(),digest,name)
        for name,digest in data['files'].items():
            file=work/name
            if file.is_dir():file=file/'src/cohort.mjs'
            check(hashlib.sha256(file.read_bytes()).hexdigest(),digest,name)
        for row in data['runs']:
            check(row['status'],0,row['name'])
            raw=gzip.decompress((source/(row['name']+'.json.gz')).read_bytes())
            check(hashlib.sha256(raw).hexdigest(),row['sha'],row['name'])
        dst=work/label
        shutil.copytree(source,dst)
        subprocess.run([sys.executable,'perf-report.py',label],cwd=work,stdout=subprocess.DEVNULL,check=True)
        check((dst/'summary.json').read_bytes(),gzip.decompress((source/'summary.json.gz').read_bytes()),label)
        print(label,len(data['runs']),'runs verified')

def correctness(work,quick):
    def node(name,key,*args,**env):
        output=subprocess.check_output(['node',name+'.mjs',*args],cwd=work,env={**os.environ,**env})
        actual=json.loads(output)
        expected=json.loads(gzip.decompress((EVIDENCE/'correctness'/(key+'.json.gz')).read_bytes()))
        if name=='cohort-proof':
            if quick:
                for r in actual['results']:
                    check(r['steps'],36,name)
                print(key,'smoke passed')
                return
            for obj in (actual,expected):
                obj.pop('utc',None)
                obj.pop('node',None)
        if name=='cohort-audit':
            # Absolute source paths and process time are not a numerical oracle.
            actual,expected=actual['cases'],expected['cases']
        check(actual,expected,key)
        print(key,'passed')
    node('cohort-plan','cohort-roles-plan')
    node('cohort-proof','proof-auto',*(['--smoke'] if quick else []),ROLES='1',AUTO='1')
    if quick:return
    node('cohort-proof','proof-explicit',ROLES='1')
    node('cohort-owners','owners')
    node('cohort-auto-audit','auto-audit',CONTROL=ENV,CANDIDATE=METER)
    node('cohort-period-check','period-check',CONTROL=ENV,CANDIDATE=METER)
    node('cohort-audit','cohort-matrix',CONTROL=ENV,CANDIDATE=METER)
    node('cohort-audit','combined-subset',CONTROL=BASE,CANDIDATE=GROUP,
         INCLUDE='^(rail-5|electric-6|heat-6|invalidation|electric-6-disabled|drift-7|moving-electric-6|afterheat-active|charge-relay)$')
    subprocess.run(['node','--test','--test-concurrency=1',GROUP+'/tests/network-roles24.test.mjs'],cwd=work,check=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['verify','quick','correctness',*SETS])
    parser.add_argument('--out',type=Path)
    args=parser.parse_args()
    if args.mode in SETS and (args.out is None or args.out.exists()):
        parser.error('timing requires an unused --out directory')
    with TemporaryDirectory(prefix='wl-cohort-') as scratch:
        work=Path(scratch)
        prepare(work)
        if args.mode=='verify':verify(work)
        elif args.mode in SETS:
            command=dict(zip(SETS,['perf.py','ablate.py','projection-followup.py']))[args.mode]
            try:
                subprocess.run([sys.executable,command],cwd=work,check=True)
                subprocess.run([sys.executable,'perf-report.py',args.mode],cwd=work,check=True)
            finally:
                if (work/args.mode).exists():shutil.copytree(work/args.mode,args.out)
        else:correctness(work,args.mode=='quick')

if __name__=='__main__':main()
