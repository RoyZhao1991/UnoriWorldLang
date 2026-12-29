"""Validate the completed smoke report before starting a new timed series."""
import datetime,hashlib,json,subprocess,sys,time
from pathlib import Path
prior,path,start,end=sys.argv[1:]
src=Path(prior)
meta=json.loads((src/'plan.json').read_text())
assert meta['mode']=='functional' and meta['samples']>=48
assert meta['digest']==hashlib.sha256((src/'samples.jsonl').read_bytes()).hexdigest()
proof=json.loads((src/'summary.json').read_text())
assert len(proof)==len(meta['labels'])
for file in ('gate.patch','worker.mjs','inputs.mjs','cold.py','decision.py','report.py'):
    assert hashlib.sha256(Path(file).read_bytes()).hexdigest()==meta['scripts'][file],file
startAt=datetime.datetime.fromisoformat(start).timestamp()
deadline=datetime.datetime.fromisoformat(end).timestamp()
assert time.time()>=startAt,'exclusive slot has not started'
assert deadline-time.time()>=180,'insufficient exclusive CPU time'
subprocess.run([sys.executable,'cold.py',path,'--blocks','16','--until',end],check=True)
for helper in ('report','decision'):
    subprocess.run([sys.executable,helper+'.py',path],check=True)
