"""Extract sanitized named outcomes from the gate logs and Maven XML reports."""
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET
import argparse
import csv
import gzip
import io
import json
import re

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[2]


def save(name, lines):
    text = '\n'.join(lines) + '\n'
    for forbidden in ('Users\\', 'Users/', '\0', '\ufffd', 'authToken=', 'GH_TOKEN=', 'password='):
        if forbidden in text:
            raise ValueError(('unexpected local data', name))
    (OUT / name).write_bytes(text.encode())


def results(directory, stem):
    if (directory / (stem + '.exit')).read_text().strip() != '0':
        raise ValueError(('nonzero exit', stem))
    return (directory / (stem + '.log')).read_bytes().decode('utf-8-sig', 'replace').replace('\0', '').splitlines()


def java_cases():
    for suite in ['surefire', 'failsafe']:
        counts = Counter()
        reports = ROOT / 'backend/target' / (suite + '-reports')
        for report in reports.glob('TEST-*.xml'):
            for case in ET.parse(report).findall('testcase'):
                if any(case.find(tag) is not None for tag in ('failure', 'error', 'skipped')):
                    raise ValueError(('failed or skipped test', case.attrib))
                method = re.split(r'[\[(]', case.get('name'))[0]
                counts[case.get('classname') + '#' + method] += 1
        if not counts:
            raise ValueError(('no reports', suite))
        for name, count in sorted(counts.items()):
            yield f'PASS\t{suite}\t{count}\t{name}'


def tap(lines):
    titles = []
    blocks = []
    for line in lines:
        if re.match(r'^ok \d+ - ', line):
            titles.append(re.sub(r'^ok \d+ - ', '', line))
        if line.startswith('# tests '):
            if len(titles) != int(line.split()[-1]):
                raise ValueError('TAP count mismatch')
            blocks.append(titles)
            titles = []
    frontend, repository = blocks
    return ['PASS\t' + suite + '\t1\t' + name for suite, names in [('node', frontend), ('repository', repository)]
            for name in names]


def mutations(names):
    java = ROOT / 'backend/target/pit-reports/mutations.xml'
    ts = ROOT / 'frontend/reports/mutation/mutation.json'
    for n, item in enumerate(ET.parse(java).getroot(), 1):
        matches = re.findall(r'\[class:([^\]]+)\]/\[(?:method|test-template):(\w+)\(',
                             item.findtext('killingTest') or '')
        tests = [names[cls + '#' + method] for cls, method in matches]
        yield ['PIT', n, item.findtext('sourceFile'), item.findtext('lineNumber'),
               item.findtext('description'), item.attrib['status'], ' '.join(map(str, tests))]
    for path, data in json.loads(ts.read_text('utf8'))['files'].items():
        for m in data['mutants']:
            failures = re.findall(r'^not ok [0-9]+ - (.+?)\r?$', m.get('statusReason', ''), re.M)
            tests = sorted({names[title] for title in failures})
            yield ['Stryker', m['id'], path, m['location']['start']['line'], m['mutatorName'],
                   m['status'].upper(), ' '.join(map(str, tests))]


def save_mutations(cases):
    names = {case.split('\t')[3]: n for n, case in enumerate(cases, 1)}
    out = io.StringIO(newline='')
    csv.writer(out, lineterminator='\n').writerows([
        ['tool', 'id', 'file', 'line', 'mutation', 'status', 'failed_run_lines'], *mutations(names)])
    (OUT / 'mutations.csv.gz').write_bytes(gzip.compress(out.getvalue().encode('utf-8-sig'), mtime=0))


def collect(directory):
    rows = list(java_cases())
    browser = []
    for stem, suite in [('expanded3', 'browser'), ('tickets', 'payment')]:
        passed = [line for line in results(directory, stem) if line.startswith('PASS ')]
        browser.extend(passed)
        if suite == 'payment':
            if not passed.pop().startswith('PASS 32 payment scenarios and 8 screenshots'):
                raise ValueError('missing payment summary')
        rows.extend('PASS\t' + suite + '\t1\t' + line[5:] for line in passed)
    release = re.findall(r'^(test_\w+) \(.*\) \.\.\. ok$', '\n'.join(results(directory, 'release6')), re.M)
    rows.extend('PASS\trelease\t1\t' + name for name in release)
    summary = []
    node = tap(results(directory, 'current-l1'))
    for name in ['l1', 'l2']:
        lines = results(directory, 'current-l1' if name == 'l1' else 'reviewed-l2')
        if tap(lines) != node:
            raise ValueError('different TAP suites')
        summary.append('$ npm run check:' + name)
        for raw in lines:
            line = re.sub(r'\x1b\[[0-9;]*m', '', raw)
            if re.match(r'^\[INFO\] (Tests run: \d+, Failures: \d+, Errors: \d+, Skipped: \d+$|BUILD SUCCESS|'
                        r'All coverage checks have been met\.|Finished at:)|^# (tests|pass|skipped|fail|cancelled|todo) |'
                        r'^\[(diff-coverage|mutation|check-workflow-policy|check-deploy-contract|check-deploy-image-sync|bundle-budget)\] |'
                        r'^Ran \d+ tests in |^OK$|^Found \d+ clones|^│ Total: |^> (npm.cmd|mvn.cmd|docker compose|wsl.exe|npx.cmd)|'
                        r'^> .*node.exe (tools/|\.github/scripts/|--test )', line):
                summary.append(re.sub(r'^[>] .*node.exe ', '> node ', line.rstrip()))
        summary.extend(['exit 0', ''])
    save_mutations(rows + node)
    save('cases.log', rows + node)
    save('browser.log', browser)
    save('gates.log', summary[:-1])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path)
    collect(parser.parse_args().directory)
