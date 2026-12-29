import csv
import json
from pathlib import Path
from statistics import median
import sys
d=Path(sys.argv[1])
data=json.loads((d/'summary.json').read_text())
decisions=json.loads((d/'decision.json').read_text())
with (d/'effects.csv').open('w') as stream:
    w=csv.writer(stream)
    w.writerow(['program','metric','A','B','C','D','A/D','A/B','D/B','A/C','D/C','B/C','B/C first','B/C second','B/C second before','B/C second after'])
    for name,entry in data.items():
        print(name,'standardSame',entry['sameStandard'],'B/C repeated against baseline',*[decisions[name][arm]['repeatedSlowdown'] for arm in 'BC'])
        for k,v in entry['metrics'].items():
            row=[name,k,*[v['raw'][a]['median'] for a in 'ABCD']]
            if 'BC' in v:
                row += [v[code]['median'] for code in ('AD','AB','DB','AC','DC','BC')]+v['BC']['halves']+[v['BC']['secondBefore'],v['BC']['secondAfter']]
                if k in ('thread.compile','wall.ready','compiler.lower','compiler.optimize','resource.peakRssKiB'):
                    print(' ',k,'ABCD',','.join('%.2f'%x for x in row[2:6]),'AD AB DB AC DC BC',','.join('%.3f'%x for x in row[6:12]))
            w.writerow(row)
