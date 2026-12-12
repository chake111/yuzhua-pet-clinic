"""Replace invalid infrastructure runs with clean copies of their original commits."""
import json
from pathlib import Path
import shutil
import subprocess
import uuid
from trial import INDEX, POOL, STATE

archive=STATE/('invalid-'+uuid.uuid4().hex[:8]+'.json')
shutil.copyfile(STATE/'index.json',archive)
for sample in INDEX['runs']:
    old=POOL/sample['id']/'project'
    new=uuid.uuid4().hex[:12]
    target=POOL/new/'project'
    target.parent.mkdir()
    subprocess.run(['git','-c','core.autocrlf=false','clone','-q','--no-local','--no-tags',str(old),str(target)],check=True)
    subprocess.run(['git','remote','remove','origin'],cwd=target,check=True)
    if subprocess.check_output(['git','rev-parse','HEAD'],cwd=target).decode().strip()!=sample['head']: raise ValueError('different baseline')
    if subprocess.check_output(['git','status','--porcelain'],cwd=target): raise ValueError('dirty copy')
    sample['id']=new
(STATE/'index.json').write_text(json.dumps(INDEX,indent=2),encoding='utf8')
