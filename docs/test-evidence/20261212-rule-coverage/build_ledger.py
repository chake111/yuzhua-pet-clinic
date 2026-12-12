"""Rebuild or verify the audit ledger using the immutable source and test snapshots."""
import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import subprocess
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
BASE = 'be181c04252ebb584b0789b6a3a0bb2a9b65e792'
PREVIOUS = '77457145d7af1ca43fb794024fcc1121a91f78e2'
TESTS = 'a1c04585532eb8845a6fb890b1a5d65f669c3f06'
ACTIONS = 'docs/test-evidence/20261211-agent-context/statement-actions.csv.gz'
SNAPSHOT = (HERE / 'platform.json').relative_to(ROOT).as_posix()
PRIORITY = '缺少逐条检查映射'
PENDING = {PRIORITY, '原文有专题检查；具体陈述覆盖待核实', '原句引用现存检查；断言对应关系待核实'}
COLUMNS = [
    'id', 'original_path', 'first_line', 'last_line', 'original_sha256', 'original_text',
    'previous_status', 'result', 'finding', 'evidence', 'evidence_kind', 'source_keys', 'passed_cases'
]
GROUPS = {
    '自动检查': ['自动检查'],
    '部分检查': ['部分检查'],
    '机制或场景定位': [
        '业务场景与夹具', '业务实现与测试', '协议及行为测试', '历史边界与回归', '发布机制', '发布配置及夹具',
        '契约或权限检查', '实现与历史实测', '实现及抽样验收', '已有验收入口', '机制与运维验收', '机制及环境条件',
        '机制或夹具', '权限检查', '构建及 lint', '构建或 lint', '类型及预算检查', '编译或架构检查', '编译检查',
        '自动检查与模式约束', '自动检查及产物', '调度配置与测试', '部署契约与夹具', '配置及测试', '门禁入口',
        '门禁或配置', '预算检查或旧限值', '验收入口', '验收脚本'
    ],
    '实现或配置': [
        '仓库及平台配置', '代码事实', '契约事实', '扫描配置', '构建配置', '生成或数据库事实', '配置事实'
    ],
    '已变更': ['已取代', '已取代或缩减', '已迁移', '已退役', '部分取代', '部分不符'],
    '历史或判断': [
        '历史交接或外部观察', '历史任务分节', '历史发布事实或推断', '历史实施步骤', '历史或外部条件',
        '历史或环境条件', '历史或设计取舍', '历史测量', '历史目标', '方案取舍或实验前提', '方案理由',
        '术语或设计取舍', '架构决策', '设计取舍或边界', '阶段记录或设计边界'
    ],
    '人工或外部条件': [
        '协作时序', '外部治理或历史步骤', '实施前提', '实施或环境条件', '平台治理或操作历史', '平台策略或历史操作',
        '运维前置条件', '部署顺序或兼容边界', '配置或历史步骤', '需真机或人工'
    ],
    '非规则': ['非规则']
}
KINDS = {result: kind for kind, results in GROUPS.items() for result in results}


def read_table(name):
    with (HERE / name).open(encoding='utf-8-sig', newline='') as source:
        return list(csv.DictReader(source))


def objects(names):
    names = sorted(set(names))
    raw = subprocess.check_output(
        ['git', 'cat-file', '--batch'], cwd=ROOT, input=('\n'.join(names) + '\n').encode()
    )
    stream = io.BytesIO(raw)
    contents = {}
    for name in names:
        header = stream.readline().split()
        if len(header) != 3 or header[1] not in (b'blob', b'commit'):
            raise ValueError(('Git object unavailable', name))
        contents[name] = stream.read(int(header[2]))
        if stream.read(1) != b'\n':
            raise ValueError(('truncated Git object', name))
    return contents


def original(row, files):
    path = row['path']
    snippet = '\n'.join(files[path][int(row['first_line']) - 1:int(row['last_line'])])
    sentences = re.split(r'(?<=[。！？；])(?=[^\s」”）)])|(?<=[.!?;])\s+(?=[A-Z\u4e00-\u9fff])', snippet.strip())
    for part in [snippet, *sentences]:
        for text in (part, part.strip()):
            if hashlib.sha256(text.encode()).hexdigest() == row['sha256']:
                return text
    raise ValueError((path, row['first_line'], '原文哈希不一致'))


def decisions(total):
    groups = {}
    for group in read_table('review.csv'):
        if group['result'] not in KINDS or not group['finding'].strip():
            raise ValueError(('invalid decision', group))
        for entry in group['ids'].split():
            first, _, last = entry.partition('-')
            start, end = int(first), int(last or first)
            if not 1 <= start <= end <= total:
                raise ValueError(('invalid range', entry))
            for index in range(start, end + 1):
                if index in groups:
                    raise ValueError(('duplicate decision', index))
                groups[index] = group
    if len(groups) != total:
        raise ValueError(('missing decisions', sorted(set(range(1, total + 1)) - groups.keys())))
    return groups


def case_name(path, lines, number, anchor):
    before = '\n'.join(lines[:number])
    if path.endswith('deploy-release.test.py') and anchor != 'def test_':
        method = re.search(r'def (test_\w+)\(', lines[number - 1])
        return method[1] if method else None
    if '/src/test/' in path and path.endswith('.java'):
        method = re.match(r'\s+void (\w+)\(', lines[number - 1])
        if method:
            return path.split('src/test/java/')[1][:-5].replace('/', '.') + '#' + method[1]
    if path.endswith('.test.mjs') and anchor != 'test(':
        names = re.findall(r'''^test\(['"](.+)['"],''', before, flags=re.M)
        if names:
            return names[-1]
    if path.endswith('design-rules.browser.mjs'):
        if 'async function verify' in before:
            for line in lines[number - 1:]:
                match = re.search(r"console\.log\('PASS (.+)'\)", line)
                if match:
                    return match[1]
                if line == '}':
                    break
    return None


def passed_cases():
    index = {}
    counts = Counter()
    for number, row in enumerate((HERE / 'cases.log').read_text('utf-8').splitlines(), 1):
        result, suite, count, name = row.split('\t')
        if result != 'PASS' or not suite or int(count) < 1 or name in index:
            raise ValueError(('invalid case', number, row))
        index[name] = f'cases.log:{number}'
        counts[suite] += int(count)
    expected = {
        'surefire': 1238, 'failsafe': 31, 'node': 193, 'repository': 46,
        'browser': 17, 'payment': 32, 'release': 4,
    }
    if counts != expected:
        raise ValueError(('unexpected execution totals', counts))
    return index


def references(groups):
    sources = {}
    for source in read_table('sources.csv'):
        key = source['key']
        if not key or key in sources:
            raise ValueError(('duplicate or empty source key', key))
        sources[key] = source
    used = {key for group in groups.values() for key in group['sources'].split()}
    if used != sources.keys():
        raise ValueError(('unknown or unused sources', used ^ sources.keys()))
    names = {}
    for key, source in sources.items():
        path, rev = source['path'], source['revision'] or TESTS
        if not path and not source['revision']:
            raise ValueError(('missing source', key))
        names[key] = f'{rev}:{path}' if path else rev + '^{commit}'
    data = objects(name for name in names.values() if not name.endswith(':' + SNAPSHOT))
    data[f'{TESTS}:{SNAPSHOT}'] = (HERE / 'platform.json').read_bytes()
    lines = {name: blob.decode('utf-8-sig').splitlines() for name, blob in data.items() if ':' in name}
    resolved = {}
    passed = passed_cases()
    runs = {}
    browser = (HERE / 'browser.log').read_text('utf-8').splitlines()
    if not browser[-1].startswith('PASS 32 payment scenarios and 8 screenshots'):
        raise ValueError('payment results unavailable')
    for key, source in sources.items():
        path = source['path']
        if not path:
            resolved[key] = source['revision']
            continue
        anchor = source['anchor']
        line = next((i for i, t in enumerate(lines[names[key]], 1) if anchor and anchor in t), None)
        if not line:
            raise ValueError(('missing anchor', key, path, anchor))
        prefix = '' if path == SNAPSHOT else (source['revision'] or TESTS[:7]) + ':'
        resolved[key] = f'{prefix}{path}:{line}'
        name = case_name(path, lines[names[key]], line, anchor)
        if name in passed:
            runs[key] = passed[name]
        if path.endswith('payment-ticket.browser.mjs'):
            runs[key] = f'browser.log:{len(browser)}'
    return resolved, runs


def build():
    old = gzip.decompress(objects([f'{PREVIOUS}:{ACTIONS}'])[f'{PREVIOUS}:{ACTIONS}'])
    rows = [r for r in csv.DictReader(io.StringIO(old.decode('utf-8-sig'))) if r['action'] in PENDING]
    if len(rows) != 1746 or sum(r['action'] == PRIORITY for r in rows) != 203:
        raise ValueError('unexpected previous cohort')
    paths = {row['path'] for row in rows}
    data = objects(f'{BASE}:{path}' for path in paths)
    files = {path: data[f'{BASE}:{path}'].decode('utf-8-sig').splitlines() for path in paths}
    groups = decisions(len(rows))
    refs, runs = references(groups)
    for index, row in enumerate(rows, 1):
        group = groups[index]
        result = group['result']
        links = [refs[key] for key in group['sources'].split()]
        passed = list(dict.fromkeys(runs[key] for key in group['sources'].split() if key in runs))
        if result == '非规则' and not links:
            links = [f"{BASE[:7]}:{row['path']}:{row['first_line']}"]
        if not links:
            raise ValueError(('missing evidence', index))
        if result == '自动检查' and not passed:
            raise ValueError(('no named test result', index, group['sources']))
        yield [
            index, row['path'], row['first_line'], row['last_line'], row['sha256'], original(row, files),
            row['action'], result, group['finding'], ' | '.join(links), KINDS[result], group['sources'],
            ' | '.join(passed)
        ]


def export(name, rows, check):
    output = io.StringIO(newline='')
    writer = csv.writer(output, lineterminator='\n')
    writer.writerow(COLUMNS)
    writer.writerows(rows)
    raw = output.getvalue().encode('utf-8-sig')
    path = HERE / name
    if check:
        data = path.read_bytes()
        if path.suffix == '.gz':
            data = gzip.decompress(data)
        if data.replace(b'\r\n', b'\n') != raw:
            raise ValueError(('ledger drift', name))
    else:
        path.write_bytes(gzip.compress(raw, mtime=0) if path.suffix == '.gz' else raw)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    rows = list(build())
    priority = [row for row in rows if row[6] == PRIORITY]
    export('ledger.csv.gz', rows, args.check)
    export('priority-203.csv', priority, args.check)
    print(json.dumps({
        'all': dict(Counter(row[10] for row in rows)),
        'priority': dict(Counter(row[7] for row in priority)),
    }, ensure_ascii=False))


if __name__ == '__main__':
    main()
