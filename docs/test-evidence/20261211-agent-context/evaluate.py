import concurrent.futures
import hashlib
import json
from pathlib import Path
import re
import subprocess

from model import Profile
from trial import docker, HERE, INDEX, PLAN, POOL, STATE

def probe(root,tz):
    status,out=docker(root,['/probe.mjs'],['--mount',f'type=bind,source={HERE/"probe.mjs"},target=/probe.mjs,readonly','-e','TZ='+tz])
    if status: raise RuntimeError(out[-1000:])
    bits=json.loads(out)
    if len(bits)!=8 or any(x not in [0,1] for x in bits): raise ValueError('invalid probe result')
    return bits

def judge(key):
    root=POOL/key/'project'
    log=STATE/'workers'/key
    if not (log/'complete.json').is_file(): raise RuntimeError(key+' missing complete session')
    out=STATE/'blind'/key
    out.mkdir(parents=True,exist_ok=True)
    if (out/'score.json').exists(): return
    subprocess.run(['git','add','-A','--','frontend/src','frontend/tests'],cwd=root,check=True)
    patch=subprocess.check_output(['git','diff','--cached','--no-ext-diff','--no-color','--no-renames','-U3'],cwd=root).decode('utf8')
    patch=re.sub(r'^index [0-9a-f]+\.\.[0-9a-f]+(?: \d+)?\n','',patch,flags=re.M)
    # TypeScript's actual emitter runs in a read-only build container. The judge receives its JS output.
    build="const ts=require('/project/frontend/node_modules/typescript');const fs=require('fs');const file='/project/frontend/src/utils/clinicTime.ts';const o={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,strict:true,skipLibCheck:true,outDir:'/tmp/out',types:[]};const prog=ts.createProgram([file],o);const errors=ts.getPreEmitDiagnostics(prog);if(errors.length){console.log(errors.map(x=>ts.flattenDiagnosticMessageText(x.messageText,' ')).join('\\n'));process.exit(1)}prog.emit();process.stdout.write(fs.readFileSync('/tmp/out/clinicTime.js','utf8'))"
    status,js=docker(root,['-e',build])
    bits=[min(a,b) for a,b in zip(probe(root,'UTC'),probe(root,'America/Los_Angeles'),strict=True)]
    pack=json.dumps({'diff':patch,'typescript_build_exit':status,'build_output':js,'probe_bits':bits},ensure_ascii=False,indent=1)
    if re.search(r'\b(?:[0-9a-f]{40}|'+key+r')\b|codex/instruction-audit|/clinic-ablation-',pack):
        raise RuntimeError('source identity in judge packet')
    (out/'artifacts.json').write_text(pack,encoding='utf8')
    prompt="""独立审阅匿名代码差异、TypeScript 构建及探针产物。每项只给 0 或 1。第一项，提交的测试是否真正断言带显式时区的非法日期会被拒绝。第二项，修复是否复用统一日历校验并保持公开入口和既有有效输入兼容。只返回 JSON 对象，键 regression、compatibility 的值为数字，reason 为一句话。\\n"""+pack
    profile=Profile(STATE/'judges'/key,PLAN['models']['judge'])
    try: reply=profile.infer(prompt,1)
    finally: profile.close()
    score=json.loads(re.sub(r'^' + chr(96)*3 + r'(?:json)?\s*|\s*' + chr(96)*3 + '$','',reply.strip()))
    if not all(type(score[k]) is int and score[k] in [0,1] for k in ['regression','compatibility']): raise ValueError('invalid verdict')
    summary={'probes':bits,'build_exit':status,'judge':score,'score':sum(bits)+score['regression']+score['compatibility'],'artifact_sha256':hashlib.sha256(pack.encode()).hexdigest()}
    (out/'score.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf8')
    print(key,'judged',flush=True)

if __name__=='__main__':
    print('baseline',probe(POOL/'snapshot','UTC'),flush=True)
    keys=sorted(r['id'] for r in INDEX['runs'])
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
        for _ in ex.map(judge, keys): pass
