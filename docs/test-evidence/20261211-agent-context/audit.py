"""Reconcile participant-visible turns, public model events, commit trees, and blind packets."""
from collections import Counter,defaultdict
import csv
import hashlib
import json
from pathlib import Path
import re
import statistics
import subprocess
import zipfile
from trial import HERE, INDEX, PLAN, POOL, STATE, TASK, TOOLS, resident, tracked

def load(p): return json.loads(p.read_text('utf8'))
def dump(p,v): p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8')
def digest(data): return hashlib.sha256(data).hexdigest()
def istext(p): return Path(p).suffix in {'.md','.mdc','.rst'} or Path(p).name=='.cursorrules'
with (HERE/'inventory.csv').open(encoding='utf-8-sig') as f:
    inventory=list(csv.DictReader(f))
alltexts={row['path'] for row in inventory if row['A_text']=='1'}
reads,found,injected,catalog,listed=[defaultdict(set) for _ in range(5)]
tree_hashes=set()
runtime_hashes=set()
judge_prefixes=set()
card=[]
for r in INDEX['runs']:
    key,arm=r['id'],r['condition']
    root=POOL/key/'project'
    work=STATE/'workers'/key
    judge=STATE/'judges'/key
    blind=STATE/'blind'/key
    def git(*args): return subprocess.check_output(['git',*args],cwd=root)
    assert git('rev-list','--count','HEAD').strip()==b'1'
    assert git('rev-parse','HEAD').decode().strip()==r['head']
    assert not git('remote').strip()
    entries=git('ls-tree','-rz','HEAD').decode().strip('\0').split('\0')
    tree_hashes.add(digest('\0'.join(x for x in entries if not istext(x.split('\t',1)[1])).encode()))
    paths=[x.split('\t',1)[1] for x in entries]
    docs={p for p in paths if istext(p)}
    assert docs=={row['path'] for row in inventory if row[arm+'_text']=='1'}
    initial=resident(root,paths)
    if arm!='A': assert initial['AGENTS.md'].strip()==PLAN['minimal']
    history=load(work/'conversation.json')
    meta=load(work/'complete.json')
    assert len(history)==meta['turns']
    exposed={'AGENTS.md'}
    for skill,*_ in initial['skills']: catalog[skill].add(key)
    notes=initial['AGENTS.md']+'\n'+json.dumps(initial['skills'],ensure_ascii=False)
    head=TOOLS+'\nResident repository context:\n'+json.dumps(initial,ensure_ascii=False)+'\nTask:\n'+TASK
    tokens=[]
    wrote_test=False
    wrote_source=False
    red_before_source=False
    verified_green=False
    for n,(reply,results) in enumerate(history,1):
        exact=head+'\nConversation so far:\n'+json.dumps(history[:n-1],ensure_ascii=False)
        assert (work/f'{n:02d}.input.txt').read_text('utf8')==exact
        events=load(work/f'{n:02d}.events.json')
        items=[e['item'] for e in events if e['type']=='item.completed']
        assert all(i['type'] in ['agent_message','error'] for i in items)
        assert [i['text'] for i in items if i['type']=='agent_message'][-1]==reply
        tokens.append(next(e['usage']['input_tokens'] for e in events if e['type']=='turn.completed'))
        if not isinstance(results,list): continue
        actions=json.loads(re.sub(r'^' + chr(96)*3 + r'(?:json)?\s*|\s*' + chr(96)*3 + '$','',reply.strip()))
        if isinstance(actions,dict): actions=[actions]
        for action,output in zip(actions,results):
            if isinstance(output,dict):
                exposed.update(output.get('scoped_context',{}))
                if output.get('exit') in [125,126,127]: raise ValueError('container infrastructure error')
                written=output.get('written','')
                wrote_test |= written.startswith('frontend/tests/')
                wrote_source |= written.startswith('frontend/src/')
                if action['op']=='test':
                    red_before_source |= wrote_test and not wrote_source and output.get('exit')==1
                    verified_green |= red_before_source and wrote_source and output.get('exit')==0
            if action['op']=='list' and isinstance(output,list):
                for p in output: listed[p].add(key)
    for p in exposed: injected[p].add(key)
    for action,p,*_ in meta['access']:
        (reads if action=='read' else found)[p].add(key)
        assert p in paths or p.startswith('frontend/tests/')
    assert (exposed | {p for op,p,*_ in meta['access'] if istext(p)})<=docs
    for log in [work,judge]:
        ctx=(log/'resident.json').read_text('utf8')
        assert not any(s in ctx for s in ['<skills_instructions>','MEMORY_SUMMARY','AGENTS.md instructions for','.agents/skills/'])
        runtime=json.loads(ctx)
        for item in runtime:
            item.pop('id',None)
            item.get('internal_chat_message_metadata_passthrough',{}).pop('create_time',None)
        canonical=re.sub(r'clinic-inference-[a-z0-9_]+','clinic-inference-profile',json.dumps(runtime,sort_keys=True))
        runtime_hashes.add(digest(canonical.encode()))
    packet=(blind/'artifacts.json').read_text('utf8')
    assert (judge/'01.input.txt').read_text('utf8').endswith(packet)
    judge_prefixes.add((judge/'01.input.txt').read_text('utf8').removesuffix(packet))
    assert not any(marker in packet for marker in [r['head'],key,'codex/instruction-audit',str(root)])
    verdict=load(blind/'score.json')
    assert digest(packet.encode())==verdict['artifact_sha256']
    card.append(dict(id=key,condition=arm,turns=len(history),red_before_source_then_green=verified_green,initial_input_tokens=tokens[0],total_input_tokens=sum(tokens),resident_package_bytes=len(notes.encode()),**verdict))
assert len(tree_hashes)==1
assert len(runtime_hashes)==len(judge_prefixes)==1
with (HERE/'exposure.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f);w.writerow(['path','bytes','explicit_read_runs','search_match_runs','resident_body_runs','resident_skill_description_runs','listed_path_runs'])
    for row in inventory:
        if row['A_text']=='1':
            p=row['path'];w.writerow([p,row['bytes'],*[' '.join(sorted(x[p])) for x in [reads,found,injected,catalog,listed]]])
summary={arm:{'scores':[r['score'] for r in card if r['condition']==arm],'median':statistics.median(r['score'] for r in card if r['condition']==arm)} for arm in 'ABC'}
winner='C'
for arm in 'BA':
    if summary[arm]['median']>=summary[winner]['median']+2: winner=arm
dump(HERE/'scores.json',dict(common_nontext_git_digest=next(iter(tree_hashes)),common_runtime_digest=next(iter(runtime_hashes)),scorecard=card,conditions=summary,winner=winner,never_explicitly_read=len(alltexts-set(p for p in alltexts if reads[p]))))
with zipfile.ZipFile(HERE/'blind-artifacts.zip','w',zipfile.ZIP_DEFLATED) as z:
    for r in card:
        for name in ['artifacts.json','score.json']:
            z.write(STATE/'blind'/r['id']/name,r['id']+'/'+name)
with zipfile.ZipFile(STATE/'transcripts.zip','w',zipfile.ZIP_DEFLATED) as z:
    for r in card:
        for kind in ['workers','judges']:
            for p in (STATE/kind/r['id']).glob('*'):
                if p.is_file(): z.write(p,str(Path(kind)/r['id']/p.name))
print(summary,winner)
