"""Verify the source ledger against the baseline and aggregate file-level decisions."""
import csv
import gzip
import hashlib
import json
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
STATE = HERE.parents[2] / 'output/context-audit'
SNAP = Path(json.loads((STATE / 'index.json').read_text('utf8'))['pool']) / 'snapshot'


def read_csv(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


inventory = read_csv(HERE / 'inventory.csv')
by_path = {r['path']: r for r in inventory}
tracked = set(subprocess.check_output(['git','ls-files','-z'],cwd=HERE.parents[2]).decode().split('\0'))
checks = {p for p in tracked if
          p.endswith(('.mjs','.java','.ts','.sh','.py','.xml','.json')) and
          (p.startswith(('backend/src/test/','frontend/tests/','.github/scripts/check-','backend/config/','frontend/tools/','.guardrails/')) or
           p.startswith('tools/check-') or '.test.' in p)}
checks_by_name = defaultdict(list)
for p in checks:
    name=Path(p).name
    checks_by_name[name].append(p)
    if name.endswith(('Test.java','IT.java')): checks_by_name[Path(name).stem].append(p)
owners = defaultdict(list)
for item in read_csv(HERE / 'mechanisms.csv'):
    owners[item['原始文件']].append(item)

def disposition(row):
    path = row['path']
    if row['class']=='J':
        return '保留候选' if path=='AGENTS.md' and row['first_line']=='31' else '仅留作历史或退出智能体上下文', ''
    if row['class']=='R':
        return '删除复述或保留在既有人类档案', ''
    refs = []
    for entry in owners[path]:
        span = re.fullmatch(r'(\d+)(?:-(\d+))?',entry['行'])
        if span and int(span[1]) <= int(row['first_line']) <= int(span[2] or span[1]) and entry['判定']=='E':
            refs.append(entry['执行位置'])
    if refs: return '原行关联可执行检查', ' | '.join(dict.fromkeys(refs))
    if by_path[path]['audience'] in {'技能文本','本地会话史'}:
        return '随本地技能或笔记退役', ''
    if by_path[path]['audience']=='人类资料/历史':
        return '保留人类资料或既有证据', ''
    explicit = {p for p in re.findall(r'[.\w\-/]+\.(?:mjs|java|ts|sh|py|xml|json)\b',row['statement']) if p in checks}
    for name in re.findall(r'[A-Za-z0-9_.-]+',row['statement']):
        paths=checks_by_name.get(name,[])
        if len(paths)==1: explicit.add(paths[0])
    if explicit: return '原句引用现存检查；断言对应关系待核实', ' | '.join(sorted(explicit))
    refs = [entry['执行位置'] for entry in owners[path] if entry['判定']=='E']
    return ('原文有专题检查；具体陈述覆盖待核实',' | '.join(dict.fromkeys(refs))) if refs else ('缺少逐条检查映射','')
exposure = {r['path']: r for r in read_csv(HERE / 'exposure.csv')}
per_file = defaultdict(Counter)
methods = Counter()
classes = Counter()
kinds = Counter()
actions = []
with gzip.open(STATE / 'source-statements.csv.gz', 'rt', encoding='utf-8-sig', newline='') as full:
    with gzip.open(HERE / 'statements.csv.gz', 'rt', encoding='utf-8-sig', newline='') as index:
        previous = None
        for row, ref in zip(csv.DictReader(full), csv.DictReader(index), strict=True):
            assert all(row[key] == val for key, val in ref.items())
            path = row['path']
            if path != previous:
                lines = (SNAP / path).read_text('utf-8-sig').splitlines()
                previous = path
            first, last = int(row['first_line']), int(row['last_line'])
            assert 1 <= first <= last <= len(lines)
            assert row['statement'] in '\n'.join(lines[first - 1:last])
            assert hashlib.sha256(row['statement'].encode()).hexdigest() == row['sha256']
            assert row['class'] in {'R', 'E', 'J'}
            per_file[path][row['class']] += 1
            methods[row['method']] += 1
            classes[row['class']] += 1
            kinds[row['unit']] += 1
            action,ref = disposition(row)
            actions.append((path,first,last,row['sha256'],row['class'],action,ref))

with gzip.open(HERE / 'statement-actions.csv.gz', 'wt', encoding='utf-8-sig', newline='') as f:
    w=csv.writer(f)
    w.writerow(['path','first_line','last_line','sha256','class','action','mechanism_scope'])
    w.writerows(actions)

with (HERE / 'dispositions.csv').open('w', encoding='utf-8-sig', newline='') as f:
    w = csv.writer(f)
    w.writerow(['path', 'bytes', 'audience', 'R', 'E', 'J', 'explicit_open_count', 'decision'])
    for row in inventory:
        path = row['path']
        data = (SNAP / path).read_bytes()
        assert len(data) == int(row['bytes']) and hashlib.sha256(data).hexdigest() == row['sha256']
        if row['A_text'] == '0':
            decision = '保留非文本技能资源'
        elif path == 'AGENTS.md':
            decision = '收敛为预登记的一句根指令'
        elif row['audience'] == '人类资料/历史':
            decision = '保留人类资料或历史记录'
        elif row['source'] == '本地忽略':
            decision = '移出仓库并归档原件'
        else:
            decision = '删除跟踪文本；原版在基线提交'
        count = per_file[path]
        n = len(exposure[path]['explicit_read_runs'].split()) if path in exposure else ''
        w.writerow([path, row['bytes'], row['audience'], *[count[c] for c in 'REJ'], n, decision])

print(json.dumps(dict(total=sum(classes.values()), classes=classes, methods=methods, units=kinds, actions=Counter(row[5] for row in actions)), ensure_ascii=False))
