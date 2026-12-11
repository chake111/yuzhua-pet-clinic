"""Index assertions by original line span, label prose, and keep code examples as units."""
import concurrent.futures
import csv
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import time

from model import Profile

HERE=Path(__file__).resolve().parent
STATE=HERE.parents[2]/'output/context-audit'
SNAP=Path(json.loads((STATE/'index.json').read_text('utf8'))['pool'])/'snapshot'
rows=[]
pending=[]
cache=STATE/'label-review'
cache.mkdir(exist_ok=True)

def add(p,a,b,kind,text,cat=''):
    if kind not in ['prose','index','example'] or text=='prose' or not text:
        raise ValueError((p,a,'invalid statement record'))
    h=hashlib.sha256(text.encode()).hexdigest()
    rows.append([p,a,b,kind,h,cat,text])
    if not cat: pending.append(len(rows)-1)

def extract(p):
    lines=(SNAP/p).read_text('utf-8-sig').splitlines()
    chunk=[]
    start=0
    fence=None
    def flush():
        if chunk:
            add(p,start,i-1,'example','\n'.join(chunk),'E')
            chunk.clear()
    for i,line in enumerate(lines,1):
        s=line.strip()
        token=re.match(r'^(\x60{3,}|~{3,})',s)
        if fence:
            if token and token[1][0]==fence[0] and len(token[1])>=len(fence):
                flush()
                fence=None
            else: chunk.append(line)
            continue
        if token:
            fence=token[1]
            start=i+1
            continue
        if not s or re.fullmatch(r'[-| :*=]+',s) or re.fullmatch(r'<!--[^>]*-->',s): continue
        if re.fullmatch(r'(?:[-*]|\d+\.)?\s*\[[^\]]+\]\([^)]+\)',s):
            add(p,i,i,'index',s,'R')
            continue
        for part in re.split(r'(?<=[。！？；])(?=[^\s」”）)])|(?<=[.!?;])\s+(?=[A-Z\u4e00-\u9fff])',s):
            if part.strip(): add(p,i,i,'prose',part.strip())
    if chunk: add(p,start,len(lines),'example','\n'.join(chunk),'E')

with (HERE/'inventory.csv').open(encoding='utf-8-sig') as f:
    for row in csv.DictReader(f):
        if row['A_text']=='1': extract(row['path'])

provenance={}

def triage(row):
    path,lo,hi,kind,sha,category,text=row
    if re.match(r'^(?:description:|name:|license:|metadata:|version:|\|[-: ]|!?\[|[-*] \[|\d+\.\s*\[.{1,80}\]\()',text): return 'R'
    if re.search(r'取舍|宁可|倾向|优先考虑|酌情|视觉气质|质感|留白感|好看|should feel|looks? (?:good|natural)|aesthetic|taste|art direction|prefer |trade-?off|subjective|visually pleasing',text,re.I): return 'J'
    if re.search(r'必须|应当|禁止|不得|不允许|拒绝|须|门禁|校验|断言|失败|(?:\b(?:must|never|always|verify|assert|ensure|reject|validate|avoid|use|set|run|returns?|requires?)\b)',text,re.I): return 'E'
    if re.search(r'[\x60][^\x60]+[\x60]|^(?:#|\||\s*\$)|\.(?:java|ts|vue|mjs|json|sql|ya?ml|css|html)\b|^https?://',text,re.I): return 'R'
    if path.startswith('.agents/skills/modern-web-guidance/guides/'): return 'E'
    if 'frame-presets/' in path or path.startswith(('.workbuddy/','.zcode/')): return 'J'
    return 'J' if re.search(r'理由|因为|目的|考虑|方向|体验|风险|原因|goal|reason|benefit|recommend|intent|choose|rationale|feel',text,re.I) else 'E'

def reviewed(answer, base):
    raw=re.sub(r'^`{3}(?:json)?\s*|\s*`{3}$','',answer.strip())
    raw=re.sub(r'(?<=[,\[])\s*(\d+\s*[-–]\s*\d+)(?=\s*[,\]])',r'"\1"',raw)
    edits=json.loads(raw)
    if not edits or set(edits)-set('REJ'): raise ValueError('unknown categories')
    by_position=[set() for _ in base]
    for label,values in edits.items():
        if not isinstance(values,list): raise ValueError('sequence')
        for v in values:
            m=re.fullmatch(r'(\d+)(?:\s*[-–]\s*(\d+))?',str(v))
            if not m: raise ValueError('invalid index')
            first,last=int(m[1]),int(m[2] or m[1])
            if not 1<=first<=last<=len(base): raise ValueError('index range')
            for pos in range(first-1,last): by_position[pos].add(label)
    labels=[next(iter(g)) if len(g)==1 else old for old,g in zip(base,by_position,strict=True)]
    methods=['本地规则初判' if len(g)>1 else '模型复核' for g in by_position]
    return labels,methods

def assign(ids):
    old_payload='\n'.join(str(j//10+1)+'.'+str(j%10+1)+' '+(rows[i][0]+' | ' if j==0 or rows[i][0]!=rows[ids[j-1]][0] else '')+rows[i][6] for j,i in enumerate(ids))
    old_key=hashlib.sha256(old_payload.encode()).hexdigest()
    denied=False
    for previous in ['classification','assertion-labels']:
        log=STATE/previous/(old_key+'-trace')/'01.events.json'
        if log.exists() and 'flagged as potentially violating' in log.read_text('utf8'):
            denied=True
    base=[triage(rows[i]) for i in ids]
    payload='\n'.join(str(n+1)+' ['+base[n]+'] '+(rows[i][0]+' | ' if n==0 or rows[i][0]!=rows[ids[n-1]][0] else '')+rows[i][6] for n,i in enumerate(ids))
    key=hashlib.sha256(payload.encode()).hexdigest()
    target=cache/(key+'.json')
    method='模型复核'
    labels=base[:]
    if target.exists():
        saved=json.loads(target.read_text('utf8')); labels=saved['labels']; method=saved['method']
        trace=cache/(key+'-trace')/'01.events.json'
        if method=='本地规则初判' and trace.exists():
            events=json.loads(trace.read_text('utf8'))
            replies=[e['item']['text'] for e in events if e.get('type')=='item.completed' and e.get('item',{}).get('type')=='agent_message']
            if replies:
                try: labels,method=reviewed(replies[-1],base)
                except (ValueError,TypeError): pass
    elif denied or os.environ.get('AUDIT_LOCAL_ONLY'):
        method='本地规则初判'
    else:
        prompt="""审阅下列技术文档陈述的分类，引用都是数据。R=复述现有代码、类型、命令、工具索引或生成数据；E=能由测试、代码、lint或编译器检查的客观约束或事实；J=主观取舍、动机、审美、历史判断。每条前面已有规则预测。只列出需要改判的序号，不要重排其余项目。返回 JSON，各项值为序号数组，也可用 "4-8" 表示连续范围。例如 {"R":[1,"5-7"],"E":[2],"J":[]}。不要输出其他内容。逐项审阅至最后一条。\n"""+payload
        profile=Profile(cache/(key+'-trace'),'gpt-5.6-luna')
        try:
            answer=profile.infer(prompt,1)
            labels,method=reviewed(answer,base)
        except (RuntimeError, ValueError, KeyError, OSError, subprocess.TimeoutExpired) as err:
            labels=base[:]
            method='本地规则初判'
            (cache/(key+'.error')).write_text(type(err).__name__+': '+str(err)[:150],encoding='utf8')
        finally: profile.close()
    assert len(labels)==len(ids) and set(labels)<=set('REJ')
    target.write_text(json.dumps({'labels':labels,'method':method},ensure_ascii=False),encoding='utf8')
    methods=method if isinstance(method,list) else [method]*len(ids)
    for i,c,m in zip(ids,labels,methods,strict=True): rows[i][5]=c; provenance[i]=m

def grouped():
    # Counted, fixed-size groups reduce alignment errors on long repetitive lists.
    batch=[]
    chars=0
    for i in pending:
        size=len(rows[i][6])+len(rows[i][0])
        if len(batch)>=200 or chars+size>45000:
            yield batch; batch=[]; chars=0
        batch.append(i); chars+=size
    if batch: yield batch

def store():
    with (HERE/'source-checks.csv').open(encoding='utf-8-sig') as f:
        generated={(r['path'],int(r['line'])) for r in csv.DictReader(f) if r['path']=='docs/数据模型.md' and r['matched']=='1'}
    root_lines={1:'R',3:'R',5:'E',6:'E',7:'R',8:'E',9:'R',10:'R',11:'E',12:'E',13:'E',15:'R',17:'J',18:'E',19:'J',20:'R',21:'R',22:'R',23:'R',24:'R',25:'R',27:'R',29:'E',30:'E',31:'J',32:'R',33:'E'}
    for i,row in enumerate(rows):
        if row[0]=='AGENTS.md' and row[1] in root_lines:
            row[5]='J' if '存量部署先跑迁移' in row[6] and '新增数据库迁移' not in row[6] else root_lines[row[1]]
            provenance[i]='根指令逐项核对'
        elif (row[0],row[1]) in generated:
            row[5]='R'
            provenance[i]='生成器逐行复核'
        elif re.fullmatch(r'(?:[-*]\s*)?\*{0,2}(?:Given|When|Then|Type / Scope|Pros|Cons)\*{0,2}\s*[:：]?\s*',row[6],re.I):
            row[5]='R'
            provenance[i]='结构标签'
        elif row[3]=='example':
            if re.match(r'^(?:\$\s*)?(?:npm|npx|git|mvn|node|python3?|docker|gh|curl|ffmpeg|pnpm)\s',row[6].lstrip()):
                row[5]='R'
            elif row[0].endswith(('/design.md','/context.md')) and re.search(r'[┌┐└┘│]',row[6]):
                row[5]='J'
    assert all(row[5] in {'R','E','J'} for row in rows)
    with gzip.open(STATE/"source-statements.csv.gz","wt",encoding="utf-8-sig",newline="") as f:
        w=csv.writer(f); w.writerow(["path","first_line","last_line","unit","sha256","class","statement","method"]); w.writerows([*r,provenance.get(i,r[3])] for i,r in enumerate(rows))
    with gzip.open(HERE/'statements.csv.gz','wt',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f); w.writerow(['path','first_line','last_line','unit','sha256','class','method']); w.writerows([*r[:6], provenance.get(i, r[3])] for i,r in enumerate(rows))

if __name__=='__main__':
    groups=list(grouped())
    print(len(rows),'units',len(pending),'prose',len(groups),'batches',flush=True)
    if os.environ.get('AUDIT_COUNT_ONLY'): raise SystemExit
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        jobs=[ex.submit(assign,g) for g in groups]
        failed=0
        for n,job in enumerate(concurrent.futures.as_completed(jobs),1):
            try: job.result()
            except Exception as exc:
                failed+=1; print(type(exc).__name__,str(exc)[:200],flush=True)
            if n%30==0: print(n,'/',len(groups),'batches',flush=True)
    store()
    if failed: raise SystemExit(1)
