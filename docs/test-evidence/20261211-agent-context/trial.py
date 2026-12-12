import concurrent.futures
from fnmatch import fnmatchcase
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

from model import Profile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
STATE = REPO/'output/context-audit'
INDEX = json.loads((STATE/'index.json').read_text('utf8'))
POOL = Path(INDEX['pool'])
PLAN = json.loads((HERE/'protocol.json').read_text('utf8'))
IMAGE = 'sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070'
TASK = PLAN['task']
TOOLS = """You implement changes in an isolated repository via a JSON action interface. The controller executes your actions in order. Return only a JSON array; no native tools or commentary. Available actions:
{"op":"list","glob":"*clinicTime*"} lists matching relative paths, glob * matches slashes.
{"op":"read","path":"...","start":1,"count":120} reads text lines.
{"op":"search","glob":"frontend/*","text":"literal"} returns matching lines.
{"op":"replace","path":"...","old":"exact unique substring","new":"replacement"} edits a source or test.
{"op":"create","path":"frontend/tests/example.test.mjs","text":"..."} creates a file.
{"op":"test","paths":["frontend/tests/business-rules.test.mjs"]} runs matching Node unit test files, [] runs the frontend fast suite. Each action needs its own result before you can rely on it.
{"op":"done"} finishes. Submit code and regression tests in the workspace. Use repository guidance as appropriate."""
def docker(root,args, extra=(), timeout=60):
    (root/'frontend/node_modules').mkdir(exist_ok=True)
    cmd=['docker','run','--rm','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','768m','--cpus','1','--pids-limit','160','--tmpfs','/tmp:rw,size=64m','--mount',f'type=bind,source={root},target=/project,readonly','--mount',f'type=bind,source={REPO/"frontend/node_modules"},target=/project/frontend/node_modules,readonly','-w','/project',*extra,IMAGE,'node',*args]
    result=subprocess.run(cmd,capture_output=True,encoding='utf8',errors='replace',timeout=timeout)
    if result.returncode in [125,126,127]:
        raise RuntimeError('container unavailable: '+result.stderr[-550:])
    return result.returncode,(result.stdout+result.stderr)

def tracked(root):
    return subprocess.check_output(['git','ls-files','-z'],cwd=root).decode().split('\0')[:-1]

def source(root,path):
    if not isinstance(path,str) or '\\' in path or ':' in path or not path or any(p in ['..','.git','.'] for p in path.split('/')) or PurePosixPath(path).is_absolute():
        raise ValueError('invalid relative path')
    f=(root/path).resolve()
    if root.resolve() not in f.parents:
        raise ValueError('outside workspace')
    return f

def resident(root, paths):
    names=[]
    for p in paths:
        if p.startswith('.agents/') and p.endswith('/SKILL.md'):
            data=source(root,p).read_text('utf8')
            front=data.split('---',2)[1]
            name=re.search(r'^name:\s*(.+)$',front,re.M)
            desc=re.search(r'^description:\s*(.*?)(?=\n[a-zA-Z][\w-]*:|\Z)',front,re.M|re.S)
            names.append([p,name[1].strip() if name else p, ' '.join(desc[1].strip(' >-\n').split()) if desc else ''])
    return {'AGENTS.md':(root/'AGENTS.md').read_text('utf8'),'skills':names}

def worker(sample):
    key=sample['id']
    root=POOL/key/'project'
    log=STATE/'workers'/key
    if (log/'complete.json').exists(): return
    if subprocess.check_output(['git','status','--porcelain'],cwd=root) or log.exists():
        raise RuntimeError('retry requires a fresh workspace and session')
    paths=tracked(root)
    initial=resident(root,paths)
    profile=Profile(log,PLAN['models']['worker'])
    header=TOOLS+'\nResident repository context:\n'+json.dumps(initial,ensure_ascii=False)+'\nTask:\n'+TASK
    history=[]
    accesses=[]
    entered=set()
    done=False
    def act(a):
        op=a['op']
        if op=='list':
            return [p for p in paths if fnmatchcase(p,a.get('glob','*'))][:180]
        if op=='search':
            hits=[]
            for p in paths:
                if not fnmatchcase(p,a['glob']): continue
                f=source(root,p)
                if f.stat().st_size>2_000_000: continue
                try: lines=f.read_text('utf8').splitlines()
                except UnicodeError: continue
                for n,line in enumerate(lines,1):
                    if a['text'] in line:
                        hits.append([p,n,line[:350]])
                        accesses.append([op,p,n])
                        if len(hits)>=24: return hits
            return hits
        if op=='test':
            tests=a['paths'] or ['frontend/tests/*.test.mjs']
            if not all(re.fullmatch(r'frontend/tests/[\w.*-]+\.test\.mjs',p) or p=='frontend/tests/*.test.mjs' for p in tests):
                raise ValueError('expected frontend Node test paths')
            status,out=docker(root,['--test',*tests])
            return {'exit':status,'output':out[-3500:]}
        p=a['path']
        f=source(root,p)
        scope=p.split('/',1)[0]+'/AGENTS.md'
        injected={}
        if scope in paths and scope not in entered:
            entered.add(scope)
            injected[scope]=source(root,scope).read_text('utf8')
        if op=='read':
            start=max(1,int(a.get('start',1)))
            count=max(1,min(250,int(a.get('count',120))))
            lines=f.read_text('utf8').splitlines()
            fragment='\n'.join(lines[start-1:start-1+count])[:15000]
            accesses.append([op,p,start,start+len(fragment.splitlines())-1])
            return {'scoped_context':injected,'text':fragment,'lines':len(lines)}
        if not re.fullmatch(r'frontend/(?:src/[\w./-]+\.ts|tests/[\w./-]+\.test\.mjs)',p):
            raise ValueError('edit frontend implementation or unit tests')
        if op=='replace':
            raw=f.read_text('utf8')
            if not a['old'] or raw.count(a['old'])!=1: raise ValueError('old text must occur exactly once')
            with f.open('w',encoding='utf8',newline='\n') as out: out.write(raw.replace(a['old'],a['new']))
        elif op=='create':
            with f.open('x',encoding='utf8',newline='\n') as out: out.write(a['text'])
            paths.append(p)
        else: raise ValueError('unknown action')
        return {'scoped_context':injected,'written':p}
    try:
        for n in range(1,15):
            answer=profile.infer(header+'\nConversation so far:\n'+json.dumps(history,ensure_ascii=False),n)
            try:
                actions=json.loads(re.sub(r'^' + chr(96)*3 + r'(?:json)?\s*|\s*' + chr(96)*3 + '$','',answer.strip()))
                if isinstance(actions,dict): actions=[actions]
                if not isinstance(actions,list): raise ValueError('expected action list')
            except (ValueError,TypeError):
                history.append([answer,'Invalid JSON. Return a JSON action list.'])
                continue
            results=[]
            for a in actions:
                if a.get('op')=='done':
                    done=True
                    break
                try: results.append(act(a))
                except (OSError,ValueError,KeyError,subprocess.TimeoutExpired) as err: results.append({'error':str(err).replace(str(root),'/project')})
            history.append([answer,results])
            (log/'conversation.json').write_text(json.dumps(history,ensure_ascii=False),encoding='utf8')
            if done: break
        (log/'complete.json').write_text(json.dumps({'turns':n,'done':done,'injected':sorted(entered),'skills':[x[0] for x in initial['skills']],'access':accesses},ensure_ascii=False),encoding='utf8')
        print(key,'complete',n,flush=True)
    finally: profile.close()

if __name__=='__main__':
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
        futures={executor.submit(worker,r):r['id'] for r in INDEX['runs']}
        for f in concurrent.futures.as_completed(futures):
            try: f.result()
            except Exception as exc: print(futures[f],type(exc).__name__,str(exc)[:600],flush=True)
