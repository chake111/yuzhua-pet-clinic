"""Build isolated single-commit replicas and inventory; run from the audit checkout."""
import argparse
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import uuid
import zipfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
STATE = REPO / 'output/context-audit'
PLAN = json.loads((HERE / 'protocol.json').read_text('utf8'))
BASE = PLAN['base']
parser = argparse.ArgumentParser()
parser.add_argument('local', type=Path)
parser.add_argument('archive', type=Path, nargs='?')
parser.add_argument('--verify-inputs', action='store_true')
options = parser.parse_args()
LOCAL = options.local.resolve()
ARCHIVE = options.archive
temporary = tempfile.TemporaryDirectory(prefix='clinic-input-check-') if options.verify_inputs else None
POOL = Path(temporary.name if temporary else tempfile.mkdtemp(prefix='clinic-ablation-'))
STAGE = POOL / 'snapshot'
STAGE.mkdir()

def git(cwd, *args):
    return subprocess.check_output(['git', '-c', 'core.autocrlf=false', *args], cwd=cwd)

zipfile.ZipFile(io.BytesIO(git(REPO, 'archive', '--format=zip', BASE))).extractall(STAGE)
for name in ['.agents', '.cursor', '.workbuddy', '.zcode']:
    if (LOCAL / name).is_dir():
        for f in (LOCAL / name).rglob('*'):
            if f.is_file() and '.git' not in f.parts and (name in ['.agents', '.cursor'] or f.suffix == '.md'):
                dest = STAGE / f.relative_to(LOCAL)
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(f, dest)
if ARCHIVE:
    with zipfile.ZipFile(ARCHIVE) as z:
        z.extractall(STAGE)
for name in ['.github/scripts/check-repository-history.mjs', '.github/scripts/check-repository-history.test.mjs', '.github/scripts/frontend-ci.mjs', 'tools/run-check.mjs']:
    (STAGE / name).write_bytes(git(REPO,'show','47dc7eb964674f7037b389ae40b5e558901ddfa4:'+name))

def is_text(f):
    return f.suffix.lower() in ['.md', '.mdc', '.rst'] or f.name == '.cursorrules'

def role(p):
    if p.startswith(('docs/test-evidence/', 'docs/品牌沿革', 'docs/上线与', 'docs/项目经历')) or p in ['README.md','docs/README.md','docs/部署步骤.md','tools/README.md','tools/demo-video/README.md']:
        return '人类资料/历史'
    if p.startswith(('.zcode/', '.workbuddy/')):
        return '本地会话史'
    if p.startswith('.agents/'):
        return '技能文本' if is_text(Path(p)) else '技能配套文件'
    return '指令/架构规范'

B = {'AGENTS.md','frontend/AGENTS.md','.agents/skills/verify-gate/SKILL.md','docs/工程规范与门禁说明.md'}
files = sorted(f for f in STAGE.rglob('*') if f.is_file())
texts = []
rows = []
common = hashlib.sha256()
for f in files:
    p = f.relative_to(STAGE).as_posix()
    b = f.read_bytes()
    if not is_text(f):
        common.update(p.encode() + b'\0' + hashlib.sha256(b).digest())
    else:
        texts.append(p)
    if is_text(f) or p.startswith('.agents/'):
        rows.append([p,len(b),hashlib.sha256(b).hexdigest(),role(p),'本地忽略' if p.startswith(('.agents/', '.workbuddy/', '.zcode/')) else 'Git',int(is_text(f)),int(p in B),int(p == 'AGENTS.md')])
manifest=HERE/'inventory.csv'
if manifest.exists():
    with manifest.open(encoding='utf-8-sig') as fp:
        expected={r['path']:r['sha256'] for r in csv.DictReader(fp)}
    actual={r[0]:r[2] for r in rows}
    if actual!=expected:
        raise ValueError('Source inventory differs. Supply the baseline local resources and retired-local.zip.')
else:
    with manifest.open('w',encoding='utf-8-sig',newline='') as out:
        writer = csv.writer(out)
        writer.writerow(['path','bytes','sha256','audience','source','A_text','B_text','C_text'])
        writer.writerows(rows)
if temporary:
    assert POOL.resolve().parent == Path(tempfile.gettempdir()).resolve()
    temporary.cleanup()
    print(f'{len(rows)} inventory hashes verified, common input {common.hexdigest()}')
    raise SystemExit

runs = []
for label in PLAN['order']:
    key = uuid.uuid4().hex[:12]
    root = POOL / key / 'project'
    shutil.copytree(STAGE, root)
    for p in texts:
        if label == 'C' and p != 'AGENTS.md' or label == 'B' and p not in B:
            (root / p).unlink()
    if label != 'A':
        (root / 'AGENTS.md').write_text(PLAN['minimal']+'\n', encoding='utf8')
    for args in [('init','-q','-b','trial'),('add','--force','.'),('-c','user.name=bench','-c','user.email=bench@localhost','commit','-qm','baseline')]:
        git(root,*args)
    if git(root,'status','--porcelain'): raise RuntimeError('dirty baseline')
    runs.append({'id':key,'condition':label,'head':git(root,'rev-parse','HEAD').decode().strip()})
STATE.mkdir(parents=True,exist_ok=True)
(STATE/'index.json').write_text(json.dumps({'pool':str(POOL),'common':common.hexdigest(),'runs':runs},indent=2),encoding='utf8')
print(f'{len(rows)} inventory entries, {len(texts)} text files, nine independent single-commit repos; {POOL}')
