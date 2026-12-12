"""Check archived API routes and data-dictionary rows against their executable sources."""
import csv
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import tempfile

here=Path(__file__).resolve().parent
repo=here.parents[2]
base=json.loads((here/'protocol.json').read_text('utf8'))['base']

def original(path):
    return subprocess.check_output(['git','show',base+':'+path],cwd=repo).decode('utf8').splitlines()

def records(lines):
    section=''
    for n,line in enumerate(lines,1):
        if line.startswith('##'): section=line
        if line.startswith('|') and re.match(r'^\|\s*(?:\d+\s*\||`)',line): yield n,section,line

spec=importlib.util.spec_from_file_location('generator',repo/'tools/gen_data_model.py')
generator=importlib.util.module_from_spec(spec)
spec.loader.exec_module(generator)
with tempfile.TemporaryDirectory(prefix='clinic-schema-audit-') as tmp:
    generator.OUT=str(Path(tmp)/'model.md')
    generator.main()
    generated={(section,line) for _,section,line in records(Path(generator.OUT).read_text('utf-8-sig').splitlines())}
rows=[]
p='docs/数据模型.md'
for n,section,line in records(original(p)):
    rows.append([p,n,'按所在表或章节核对完整数据行',int((section,line) in generated),'tools/gen_data_model.py'])

p='docs/接口文档.md'
paths=json.loads((repo/'contracts/openapi.json').read_text('utf8'))['paths']
for n,line in enumerate(original(p),1):
    m=re.match(r'^\|\s*(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\|\s*`([^`]+)`',line)
    if m:
        method,route=m.groups()
        rows.append([p,n,'核对 HTTP 方法与路径',int(method.lower() in paths.get(route,{})),'contracts/openapi.json'])
with (here/'source-checks.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f); w.writerow(['path','line','check','matched','source']); w.writerows(rows)
for p in sorted({r[0] for r in rows}):
    group=[r for r in rows if r[0]==p]
    print(p,sum(r[3] for r in group),'/',len(group))
