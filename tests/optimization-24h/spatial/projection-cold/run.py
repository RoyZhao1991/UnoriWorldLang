"""Rebuild from frozen Git objects, never patch or time the current working tree."""
import argparse
import datetime
import gzip
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE=Path(__file__).resolve().parent
ARCHIVE=HERE.parents[3]/'evidence/optimization-24h/spatial/projection-cold'
sys.dont_write_bytecode=True

def module(path):
    spec=importlib.util.spec_from_file_location('frozen_'+path.stem,path)
    library=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(library)
    return library

def command(work,*args):
    return subprocess.run([sys.executable,*args],cwd=work,check=True,stdout=subprocess.DEVNULL)

def match(value,expected,label):
    if value!=expected:raise ValueError('mismatch in '+str(label))

def verify(work,cold,versions):
    contents=subprocess.check_output(['node',str(work/'inputs.mjs')],cwd=cold.FROZEN,
        env={**cold.safe_env(),'CONTROL':'main-roles','CANDIDATE':'main-roles-env'})
    corpus=json.loads(contents)
    for label in ('preflight','cold'):
        source=ARCHIVE/label
        target=work/label
        target.mkdir()
        plan=json.loads((source/'plan.json').read_text())
        for name,digest in plan['scripts'].items():
            if name.endswith('.log'):continue
            match(cold.digest((work/name).read_bytes()),digest,name)
        for arm,entries in versions.items():
            for filename,raw in entries.items():
                match(cold.digest(raw),plan['sources'][arm][filename],filename)
        for case,digest in plan['packets'].items():
            payload=json.dumps(corpus[case],ensure_ascii=False,separators=(',',':')).encode()
            match(cold.digest(payload),digest,case)
        shutil.copyfile(source/'plan.json',target/'plan.json')
        samples=gzip.decompress((source/'samples.jsonl.gz').read_bytes())
        match(cold.digest(samples),plan['digest'],label)
        (target/'samples.jsonl').write_bytes(samples)
        rows=samples.splitlines()
        for i in range(0,len(rows),4):
            group=[json.loads(row) for row in rows[i:i+4]]
            entry=group[0]
            by={r['arm']:r for r in group}
            match(set(by),set('ABCD'),entry['label'])
            for r in group:match((r['label'],r['block']),(entry['label'],entry['block']),label)
            cold.check(entry['label'],by)
        command(work,'report.py',label)
        match((target/'summary.json').read_bytes(),gzip.decompress((source/'summary.json.gz').read_bytes()),label)
        if label=='cold':
            command(work,'decision.py',label)
            command(work,'scan.py',label)
            match((target/'decision.json').read_bytes(),gzip.decompress((source/'decision.json.gz').read_bytes()),label)
            match((target/'effects.csv').read_text(),(ARCHIVE/'effects.csv').read_text(),'effects.csv')
        print(label,len(rows),'processes verified')

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['verify','preflight','measure'])
    parser.add_argument('--out',type=Path)
    args=parser.parse_args()
    if args.mode=='measure' and (not args.out or args.out.exists()):
        parser.error('use an unused --out directory for new measurements')
    with TemporaryDirectory(prefix='wl-projection-') as tmp:
        root=Path(tmp)
        work=root/'trial'
        shutil.copytree(HERE,work)
        cold=module(work/'cold.py')
        cold.FROZEN.mkdir()
        module(HERE.parent/'cohort/run.py').prepare(cold.FROZEN)
        if args.mode=='verify':
            verify(work,cold,cold.prepare(root/'variant'))
            return
        # The calibration and timed samples are always separate processes.
        command(work,'cold.py','validation')
        command(work,'report.py','validation')
        print('Functional preflight passed',flush=True)
        if args.mode=='measure':
            start=datetime.datetime.now(datetime.timezone.utc)
            stop=start+datetime.timedelta(hours=1)
            try:
                command(work,'capture.py','validation','measured',start.isoformat(),stop.isoformat())
                command(work,'scan.py','measured')
            finally:
                if (work/'measured').exists():shutil.copytree(work/'measured',args.out)

if __name__=='__main__':main()
