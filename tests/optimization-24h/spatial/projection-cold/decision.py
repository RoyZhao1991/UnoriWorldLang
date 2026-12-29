"""Conservative interpretation of the cold process comparisons."""
import json
from pathlib import Path
from statistics import median
import sys
d=Path(sys.argv[1])
data=json.loads((d/'summary.json').read_text())
out={}
for label,r in data.items():
  m=r['metrics']
  # A slower or faster direction must survive both launch orders and both
  # halves against both copies of baseline, not merely one median.
  def observation(key,arm):
    record=m[key]
    trials=[record[base+arm] for base in ('A','D')]
    ratios=[ratio for v in trials for ratio in [*v['halves'],v['secondBefore'],v['secondAfter']]]
    centre=median(v['median'] for v in trials)
    sham=record['AD']
    spread=abs(sham['median']-1)
    return {'centre':centre,'checks':ratios,'sham':sham['median'],
       'repeatedSlower':max(ratios)<1 and 1-centre>spread,
       'repeatedFaster':min(ratios)>1 and centre-1>spread}
  out[label]={}
  print(label)
  for arm in ('B','C'):
    metrics={k:observation(k,arm) for k in ['wall.ready','thread.compile','compiler.lower','compiler.optimize']}
    repeated=all(metrics[k]['repeatedSlower'] for k in ['wall.ready','thread.compile'])
    out[label][arm]={'metrics':metrics,'repeatedSlowdown':repeated}
    print(' ',arm,'repeated' if repeated else 'mixed',','.join('%.4f'%metrics[k]['centre'] for k in metrics),
          'sham',','.join('%.4f'%metrics[k]['sham'] for k in metrics))
(d/'decision.json').write_text(json.dumps(out,separators=(',',':'))+'\n')
