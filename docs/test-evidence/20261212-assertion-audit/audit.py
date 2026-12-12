"""Reconstruct row decisions and scoped assertion evidence from immutable Git inputs."""
import argparse
import ast
import csv
import gzip
import hashlib
import io
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PRIOR = HERE.with_name('20261212-rule-coverage')
sys.dont_write_bytecode = True
sys.path.insert(0, str(PRIOR))
import build_ledger as previous

TESTS = '30513646ead6bbad7c5f7207df7dddebd2cc2620'
BASE = 'f0e40253b948d9566b802a30e6df09e0e1778224'


def require(value, *error):
    if not value:
        raise ValueError(error)


def cases(directory):
    index = {}
    for num, line in enumerate((directory / 'cases.log').read_text('utf-8').splitlines(), 1):
        passed, suite, count, name = line.split('\t')
        require(passed == 'PASS' and int(count) > 0 and name not in index, line)
        index[name] = (num, suite, int(count))
    return index


def sources(commit=TESTS):
    paths = subprocess.check_output(['git', 'ls-tree', '-r', '--name-only', commit, '--',
                                     'backend/src/test/java', 'frontend/tests', '.github/scripts'],
                                    cwd=ROOT, encoding='utf8').splitlines()
    blobs = previous.objects(commit + ':' + s for s in paths
                             if s.endswith(('.java', '.test.mjs', '.browser.mjs', '.test.py')))
    return {k.split(':', 1)[1]: v.decode('utf-8-sig').splitlines() for k, v in blobs.items()}


def scopes(files):
    result = {}
    for path, lines in files.items():
        if path.endswith('.test.py'):
            for method in ast.walk(ast.parse('\n'.join(lines))):
                if isinstance(method, ast.FunctionDef) and method.name.startswith('test_'):
                    result.setdefault(method.name, []).append((path, method.lineno - 1, method.end_lineno - 1))
            continue
        for i, line in enumerate(lines):
            if path.endswith('.java'):
                m = re.match(r'    (?:public )?void (\w+)\(', line)
                if not m:
                    continue
                name = path.split('src/test/java/')[1][:-5].replace('/', '.') + '#' + m[1]
                end = lines.index('    }', i + 1)
            elif path.endswith('.test.mjs'):
                m = re.match(r"""test\(['"](.+?)['"],""", line)
                if not m:
                    continue
                name = m[1]
                end = lines.index('})', i + 1)
            elif path.endswith('design-rules.browser.mjs') and line.startswith('async function verify'):
                end = lines.index('}', i + 1)
                names = re.findall(r"console\.log\('PASS (.+?)'\)", '\n'.join(lines[i:end]))
                if not names:
                    continue
                name, = names
            else:
                continue
            result.setdefault(name, []).append((path, i, end))
    path = 'frontend/tests/payment-ticket.browser.mjs'
    lines = files[path]
    spans = []
    for func in ['verifyPaymentInteraction', 'runScenario']:
        i, = [num for num, line in enumerate(lines) if line.startswith('async function ' + func + '(')]
        spans.append((path, i, lines.index('}', i + 1)))
    result['payment: all 32 combinations'] = spans
    return result


def keys():
    index = {num: name for name, (num, _, _) in cases(PRIOR).items()}
    with (HERE / 'case-keys.csv').open(encoding='utf-8-sig') as stream:
        for row in csv.DictReader(stream):
            num, title = int(row['key']), row['case']
            require(num not in index and title not in index.values(), 'duplicate case', row)
            index[num] = title
    require(set(index) == set(range(1, 621)), 'missing case keys')
    return index


CHECK = re.compile(r'\bassert\.|\b(?:assert\w*|verify(?!BookingRetry)\w*|expect\w*|check(?:Palette)?|andExpect|'
                   r'waitFor(?:Function|URL)?|should\w*)\s*\(')


def focus_lines(links, reviews):
    focus = {}
    with (HERE / 'focus.csv').open(encoding='utf8') as data:
        for row in csv.DictReader(data):
            key = int(row['key'])
            line_numbers = list(expand(row['lines']))
            for num in expand(row['ids']):
                require(key in reviews[num][2] and (num, key) not in focus, 'bad focus', num, key)
                require(line_numbers and set(line_numbers) <= set(links[key][1]), 'not a check', num, key, line_numbers)
                focus[num, key] = line_numbers
    return focus


LABELS = {'D': '直接验证', 'P': '部分验证', 'M': '人工或环境条件',
          'H': '历史或方案记录', 'I': '无独立规则', 'S': '已被取代'}
RUNS = {'surefire': 1243, 'failsafe': 43, 'node': 208, 'repository': 53,
        'browser': 24, 'payment': 32, 'release': 6}


def expand(spec):
    for item in spec.split():
        start, _, end = item.partition('-')
        require(0 < int(start) <= int(end or start), 'bad interval', item)
        yield from range(int(start), int(end or start) + 1)


def decisions():
    result = {}
    with (HERE / 'review.csv').open(encoding='utf-8-sig', newline='') as handle:
        for line, row in enumerate(csv.DictReader(handle), 2):
            grade = row['grade']
            require(grade in {*LABELS, 'D-', 'P-', 'D~'} and row['scope'], 'invalid review', line)
            ids = [] if row['cases'] == '-' else list(map(int, row['cases'].split()))
            require((grade[0] in 'DP') == bool(ids) and len(set(ids)) == len(ids), 'case mismatch', line)
            for num in expand(row['ids']):
                require(num not in result, 'duplicate review', num)
                result[num] = (line, grade, ids, row['scope'])
    require(result.keys() == set(range(1, 1747)), 'review must partition 1746 statements')
    return result


def load_runs():
    runs = cases(HERE)
    counts = Counter()
    for _, suite, count in runs.values():
        counts[suite] += count
    require(counts == RUNS, 'execution totals', counts)
    for name, (_, suite, count) in cases(PRIOR).items():
        require(name in runs and runs[name][1:] == (suite, count), 'prior result missing', name)
    browser = (HERE / 'browser.log').read_text(encoding='utf8').splitlines()
    require([line[5:] for line in browser[:-1]] == [name for name, (_, suite, _) in runs.items()
                                                     if suite in ('browser', 'payment')], 'browser results differ')
    require(browser[-1].startswith('PASS 32 payment scenarios and 8 screenshots'), 'payment coverage')
    gates = (HERE / 'gates.log').read_text(encoding='utf8')
    require(gates.count('exit 0') == 2 and 'BUILD FAILURE' not in gates, 'gate failure')
    for part, expected in zip(gates.split('exit 0')[:2], [('surefire',), ('surefire', 'failsafe')]):
        require(part.count('[INFO] BUILD SUCCESS') == len(expected), 'Maven or PIT failure')
        maven = re.findall(r'^\[INFO\] Tests run: (\d+), Failures: 0, Errors: 0, Skipped: 0$', part, re.M)
        require([int(n) for n in maven] == [counts[suite] for suite in expected], 'Maven results differ')
        for report in ['tests', 'pass']:
            require(re.findall(r'^# ' + report + r' (\d+)$', part, re.M) ==
                    [str(counts[suite]) for suite in ('node', 'repository')], 'TAP results differ')
        require(f'Ran {counts["release"]} tests in ' in part and '\nOK\n' in part, 'release suite')
    for term in ['[mutation] PASS (java', '[mutation] PASS (ts', '[diff-coverage] PASS (lang=java)',
                 '[diff-coverage] PASS (lang=ts)', 'docker compose config --quiet', 'Found ', '[bundle-budget]']:
        require(term in gates, 'missing gate', term)
    return runs


def validate_mutations(runs):
    totals = Counter()
    stats = Counter()
    by_run = Counter()
    seen = set()
    with gzip.open(HERE / 'mutations.csv.gz', 'rt', encoding='utf-8-sig', newline='') as data:
        for row in csv.DictReader(data):
            tool, num = row['tool'], int(row['id'])
            require((tool, num) not in seen, 'duplicate mutation', tool, num)
            seen.add((tool, num))
            status = row['status']
            require(status in ('KILLED', 'SURVIVED', 'NO_COVERAGE'), 'unexpected result', row)
            affected = [int(i) for i in row['failed_run_lines'].split()]
            require((status == 'KILLED') == bool(affected) and len(set(affected)) == len(affected),
                    'missing or duplicate failure evidence', row)
            totals[tool] += 1
            stats[tool, row['file'], status] += 1
            by_run.update(affected)
    require(totals == {'PIT': 130, 'Stryker': 662}, 'mutation totals', totals)
    require(set(by_run) <= {i for i, _, _ in runs.values()}, 'unknown failure')
    gates = (HERE / 'gates.log').read_text(encoding='utf-8')
    scores = []
    for tool, path in sorted({(tool, path) for tool, path, status in stats}):
        killed, survived, none = [stats[tool, path, key] for key in ['KILLED', 'SURVIVED', 'NO_COVERAGE']]
        total = killed + survived + none
        require(f'{path}: {killed}/{total} ' in gates, 'score mismatch', path)
        scores.append([tool, path, killed, survived, none])
    return by_run, scores


def old_refs(row):
    refs = set()
    for item in row[-1].split(' | '):
        if item:
            log, num = item.split(':')
            require(log in ('cases.log', 'browser.log'), 'unrecognized link', item)
            require(log != 'browser.log' or num == '50', 'payment summary changed', item)
            refs.add(int(num) if log == 'cases.log' else 597)
    return refs


def prior_verdict(refs, grade, used):
    if not refs:
        return '原无具名关联'
    if grade[0] in 'IHMS':
        return '原关联不适用'
    if not refs.intersection(used) or grade.endswith('-'):
        return '原关联未证实'
    if grade == 'D' and refs.issuperset(used):
        return '原断言可直接支持'
    return '原断言仅支持部分'


HELPERS = {
    11: ['requireNullMarkedPackages'],
    **{key: ['assertRejected'] for key in (77, 78, 80, 82, 83)},
    47: ['verifyRequest'],
    48: ['assertContractInvariants', 'assertOperationMetadata', 'assertUnionAndSubframes',
         'assertNoSensitiveResponseFields'],
    50: ['assertNoSensitiveResponseFields'],
    132: ['assertConservation'], 146: ['verifyValidBatch'], 147: ['assertConservation'],
    351: ['checkPalette'],
    **{key: ['assertCodes'] for key in range(486, 491)},
    **{key: ['assertTokenColor'] for key in (524, 527, 528, 531)},
    **{key: ['assertSeparated'] for key in (519, 525)},
    **{key: ['assertTokenColor', 'assertSeparated'] for key in (522, 534)},
    **{key: ['assert_version'] for key in (568, 569, 571)},
    597: ['verifyRetryFlow'],
}


def include_helpers(key, spans, files):
    path = spans[0][0]
    source = files[path]
    spans = list(spans)
    for helper in HELPERS.get(key, []):
        pattern = r'^(?:    private (?:static )?void |(?:async )?function |    def )' + helper + r'\('
        begin, = [i for i, line in enumerate(source) if re.match(pattern, line)]
        require(any(any(helper + '(' in s for s in source[a:b]) for _, a, b in spans),
                'detached helper', key, helper)
        if path.endswith('.py'):
            end, = [node.end_lineno - 1 for node in ast.walk(ast.parse('\n'.join(source)))
                    if isinstance(node, ast.FunctionDef) and node.name == helper]
        else:
            end = source.index('    }' if path.endswith('.java') else '}', begin + 1)
        spans.append((path, begin, end))
    return spans


def excerpt(lines, start, end):
    code = lines[start].strip()
    indent = len(lines[start]) - len(lines[start].lstrip())
    for line in lines[start+1:end]:
        text = line.strip()
        if not text or text.startswith(('//', '#', '/*', '*')):
            break
        if len(line) - len(line.lstrip()) <= indent and not text.startswith(('.', '])', '})', '))')):
            break
        if CHECK.search(text) and not text.startswith('.'):
            break
        code += '\n    ' + text
    return code


def check_sites(files, runs, reviews):
    methods = scopes(files)
    catalog = keys()
    used = {k for _, _, ids, _ in reviews.values() for k in ids}
    require(set(range(572, 621)) <= used, 'unmapped new cases')
    with gzip.open(PRIOR / 'ledger.csv.gz', 'rt', encoding='utf-8-sig', newline='') as data:
        earlier = csv.reader(data)
        next(earlier)
        original = {key for row in earlier for key in old_refs(row)}
    links = {}
    evidence = []
    for key in sorted(used | original):
        name = catalog[key]
        spans = methods.get(name, [])
        require(len(spans) == (2 if key == 597 else 1), 'ambiguous or missing test', key, name)
        if key == 597:
            names = [k for k, (_, suite, _) in runs.items() if suite == 'payment']
            require(len(names) == 32, 'payment scenarios')
        else:
            names = [name]
        run_refs = [str(runs[n][0]) for n in names]
        suite = runs[names[0]][1]
        spans = include_helpers(key, spans, files)
        path = spans[0][0]
        locations = []
        chunks = []
        for file, begin, end in spans:
            lines = files[file]
            require(path == file, 'multiple files', key)
            chunks.extend(lines[begin:end + 1])
            for ix in range(begin + 1, end + 1):
                code = lines[ix].strip()
                required_row = key == 574 and code.startswith('int id = queryInt("SELECT id FROM notice WHERE ')
                if (required_row or CHECK.search(code)) and not code.startswith(('//', '#', '*', '/*')):
                    locations.append((ix + 1, excerpt(lines, ix, end + 1)))
        require(locations, 'empty assertion scope', key)
        links[key] = (path, [n for n, _ in locations])
        digest = hashlib.sha256('\n'.join(chunks).encode()).hexdigest()
        evidence.append([key, suite, name, ' '.join(run_refs), path,
                         ' '.join(f'{i+1}-{j+1}' for _, i, j in spans), digest,
                         '\n'.join(f'{n} {text}' for n, text in locations)])
    return links, evidence


def original_methods(before, original, evidence):
    index = scopes(before)
    found = {}
    for key, _, title, _, path, _, digest, *_ in evidence:
        if key not in original:
            continue
        spans = include_helpers(key, index[title], before)
        require(all(file == path for file, _, _ in spans), 'prior case moved', key)
        body = [line for file, a, b in spans for line in before[file][a:b + 1]]
        require(hashlib.sha256('\n'.join(body).encode()).hexdigest() == digest,
                'prior case body changed', key, title)
        found[key] = ' '.join(f'{a+1}-{b+1}' for _, a, b in spans)
    require(found.keys() == original.keys(), 'missing prior bodies')
    return found


def table(path, rows, check):
    raw = io.StringIO(newline='')
    csv.writer(raw, lineterminator='\n').writerows(rows)
    output = raw.getvalue().encode('utf-8-sig')
    target = HERE / path
    if check:
        actual = target.read_bytes()
        if path.endswith('.gz'):
            actual = gzip.decompress(actual)
        require(actual.replace(b'\r\n', b'\n') == output, 'out of date', path)
    else:
        target.write_bytes(gzip.compress(output, mtime=0) if path.endswith('.gz') else output)


def validate_probes(evidence):
    index = {row[0] for row in evidence}
    rows = (HERE / 'probe.log').read_text(encoding='utf8').splitlines()
    require(rows[-1].startswith('CONTROL 421 stayed green'), 'missing specificity control')
    detected = Counter()
    for row in rows[:-1]:
        label, key, target, edit = row.split(' ', 3)
        require(label == 'DETECTED' and int(key) in index and target and ' -> ' in edit, 'unmatched probe', row)
        detected[int(key)] += 1
    require(sum(detected.values()) == 23 and len(set(rows)) == 24, 'missing or repeated probe')
    shell = (HERE / 'shell-probe.log').read_text(encoding='utf-8-sig').splitlines()
    require(620 in index and shell == ['PASS 620 baseline syntax failures 0', 'PASS 620 inline syntax failures 1',
                                       'PASS 620 multiline syntax failures 1'], 'shell controls')
    detected[620] = 2
    return detected


def build(check):
    rel = PRIOR.relative_to(ROOT).as_posix()
    blob = BASE + ':' + rel + '/ledger.csv.gz'
    require(previous.objects([blob])[blob] == (PRIOR / 'ledger.csv.gz').read_bytes(), 'prior ledger changed')
    rows = list(previous.build())
    previous.export('ledger.csv.gz', rows, True)
    require(sum(bool(row[-1]) for row in rows) == 730, 'prior split')
    reviews = decisions()
    runs = load_runs()
    hits, scores = validate_mutations(runs)
    links, evidence = check_sites(sources(), runs, reviews)
    probes = validate_probes(evidence)
    old_counts = Counter(k for row in rows for k in old_refs(row))
    new_counts = Counter(k for _, _, ids, _ in reviews.values() for k in ids)
    with (HERE / 'withdrawn.csv').open(encoding='utf8') as data:
        removed = list(csv.DictReader(data))
        require(all(row['observed'] and row['missing'] for row in removed), 'withdrawal without reason')
        require(sorted(int(row['key']) for row in removed) == sorted(old_counts.keys() - new_counts.keys()),
                'withdrawals differ')
    prior_sites = original_methods(sources(BASE), old_counts, evidence)
    for record in evidence:
        failure_counts = [hits[int(i)] for i in record[3].split()]
        record.extend([sum(failure_counts) or '', probes[record[0]] or '',
                       old_counts[record[0]], new_counts[record[0]], prior_sites.get(record[0], '')])
    table('mutation-summary.csv', [['tool', 'file', 'killed', 'survived', 'not_covered'], *scores], check)
    focus = focus_lines(links, reviews)
    ledger = [[*previous.COLUMNS[:6], 'initial_status', 'prior_result', 'prior_finding', 'prior_evidence',
               'prior_kind', 'prior_sources', 'prior_passes', 'prior_verdict', 'grade', 'scope',
               'review_line', 'case_keys', 'assertion_sites', 'removed_legacy_keys']]
    counts = Counter()
    changes = Counter()
    pairs = [['id', 'key', 'prior', 'current', 'review', 'focused', 'check_lines']]
    for row in rows:
        num = int(row[0])
        line, grade, used, scope = reviews[num]
        refs = old_refs(row)
        verdict = prior_verdict(refs, grade, used)
        require(not grade.endswith('-') or (refs and not refs.intersection(used)), 'conflicting rejection', num)
        require(not grade.endswith('~') or refs.intersection(used), 'missing partial support', num)
        status = LABELS[grade[0]]
        counts[bool(refs), status] += 1
        changes[verdict] += 1
        for key in sorted(refs.union(used)):
            action = ('沿用' if key in refs else '新增关联') if key in used else (
                '不适用' if verdict == '原关联不适用' else '撤下关联')
            selected = focus.get((num, key), links[key][1]) if key in used else []
            pairs.append([num, key, int(key in refs), int(key in used), action,
                          int((num, key) in focus), ' '.join(map(str, selected))])
        sites = []
        for key in used:
            path, numbers = links[key]
            chosen = focus.get((num, key), numbers)
            sites.append(f"{key} {path}:" + ','.join(map(str, chosen)))
        ledger.append([*row, verdict, status, scope, line, ' '.join(map(str, used)), ' | '.join(sites),
                       ' '.join(map(str, sorted(refs.difference(used))))])
    table('assertions.csv', [['key', 'suite', 'case', 'run_lines', 'file', 'lines', 'scope_sha256', 'checks', 'mutation_failures', 'targeted_probes', 'prior_rows', 'current_rows', 'prior_lines'],
                             *evidence], check)
    table('ledger.csv.gz', ledger, check)
    table('links.csv.gz', pairs, check)
    table('summary.csv', [['结论', '原无关联', '原有关联', '总计'],
                          *[[v, counts[False, v], counts[True, v], counts[False, v]+counts[True, v]]
                            for v in LABELS.values()], ['合计', 1016, 730, 1746]], check)
    table('recheck.csv', [['旧关联判定', '条数'], *sorted(changes.items())], check)
    table('transitions.csv', [['原关联复核', '新结论', '条数'],
                              *[[a, b, n] for (a, b), n in sorted(Counter(
                                  (row[13], row[14]) for row in ledger[1:]).items())]], check)
    table('metadata.csv', [['item', 'value'], ['parent', BASE], ['scored_tree', TESTS],
                           ['l2_start', 'f0b60dd2466967ff54fda65511f16e45449af0fd'],
                           ['l2_repository_phase', TESTS], ['l1', TESTS],
                           ['controls', 'python -B ' + HERE.relative_to(ROOT).as_posix() + '/controls.py'],
                           ['probes', 'node ' + HERE.relative_to(ROOT).as_posix() + '/probe.mjs'],
                           ['shell_probes', 'python3 -B ' + HERE.relative_to(ROOT).as_posix() + '/shell-probe.py'],
                           ['check', 'python -B ' + HERE.relative_to(ROOT).as_posix() + '/audit.py --check'],
                           ['prior_passes', '20261212-rule-coverage/cases.log 或 browser.log 的行号'],
                           ['keys_1_571', '20261212-rule-coverage/cases.log 行号'],
                           ['keys_572_620', 'case-keys.csv，597 合并 32 项支付组合'],
                           ['run_lines', 'cases.log 行号，参数化用例合并统计'],
                           ['review_line', 'review.csv 行号，后缀 - 表示原关联未证实，~ 表示原关联部分支持'],
                           ['assertion_sites', 'focus.csv 指定的行，其他关联列出方法和已核对辅助函数中的检查位置'],
                           ['mutation_failures', 'PIT 首个杀死变异的测试或 Stryker 报告中失败的 TAP 用例计数'],
                           ['targeted_probes', '内存副本或临时工作流注入故障时触发目标用例的次数'],
                           ['prior_rows', '此前引用该用例的陈述数'], ['current_rows', '本次引用该用例的陈述数'],
                           ['prior_lines', '此前用例在基线提交中的行范围，与本次方法和辅助函数的 SHA256 一致'],
                           ['prior_case_keys', len(old_counts)], ['current_case_keys', len(new_counts)],
                           ['new_cases', len(set(runs) - set(cases(PRIOR)))],
                           ['executions', sum(RUNS.values())],
                           ['links.csv.gz', '逐条关联到 assertions.csv 的 key，focused=1 表示逐行选取了检查位置'],
                           ['prior_pairs', sum(old_counts.values())], ['current_pairs', sum(new_counts.values())],
                           ['retained_pairs', sum(row[4] == '沿用' for row in pairs[1:])],
                           *[[code, meaning] for code, meaning in LABELS.items()]], check)
    print('rows', len(ledger) - 1, 'cases', len(evidence), 'focused', len(focus))
    print(dict(changes))
    print(dict(counts))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true')
    build(parser.parse_args().check)
