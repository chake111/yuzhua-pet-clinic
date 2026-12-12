"""Isolated inference profile; project access is mediated by the trial controller."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

FLAGS = []
for feature in ['apps','plugins','remote_plugin','multi_agent','shell_tool','unified_exec','computer_use','memories','shell_snapshot','goals']:
    FLAGS += ['--disable', feature]
FLAGS += ['--enable','skip_host_skill_discovery','-c','web_search="disabled"','-c','model_reasoning_effort="low"','-c','skills.bundled.enabled=false','-c','project_doc_max_bytes=0']
ambient = list((Path.home()/'.agents/skills').rglob('SKILL.md'))
FLAGS += ['-c','skills.config=['+','.join('{path='+json.dumps(p.as_posix())+',enabled=false}' for p in ambient)+']']
CLI = shutil.which('codex.exe')
if not CLI:
    CLI = str(next((Path(os.environ['APPDATA'])/'npm/node_modules/@openai/codex').rglob('bin/codex.exe')))

class Profile:
    def __init__(self, log, model):
        self.model = model
        self.log = log
        self.temp = tempfile.TemporaryDirectory(prefix='clinic-inference-')
        base = Path(self.temp.name)
        self.cwd = base/'work'
        self.cwd.mkdir()
        self.profile = base/'profile'
        self.profile.mkdir()
        self.auth = self.profile/'auth.json'
        original = Path(os.environ.get('CODEX_HOME',Path.home()/'.codex'))/'auth.json'
        os.link(original, self.auth)
        self.env = {k:v for k,v in os.environ.items() if (k.upper() in ['SYSTEMROOT','WINDIR','COMSPEC','PATH','PATHEXT','TEMP','TMP','APPDATA','LOCALAPPDATA','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','PROGRAMFILES','PROGRAMFILES(X86)','PROGRAMDATA','SYSTEMDRIVE','USERNAME','USERDOMAIN'] or k.upper().startswith('PROCESSOR_'))}
        self.env.update(CODEX_HOME=str(self.profile),USERPROFILE=str(base),HOME=str(base),PYTHONUTF8='1',RUST_LOG='error')
        self.log.mkdir(parents=True,exist_ok=True)
        result = subprocess.run([CLI,'debug','prompt-input',*FLAGS],cwd=self.cwd,env=self.env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=90)
        result.check_returncode()
        self.prompt = result.stdout.decode('utf8')
        (self.log/'resident.json').write_text(self.prompt,encoding='utf8')
        if any(s in self.prompt for s in ['<available_skills>','<skills_instructions>','.agents/skills','<memory_summary>','MEMORY_SUMMARY','AGENTS.md instructions for']):
            self.close()
            raise RuntimeError('ambient document/skill detected, see resident.json')

    def infer(self, prompt, number):
        f = self.log / f'{number:02d}'
        f.with_suffix('.input.txt').write_text(prompt,encoding='utf8')
        result = subprocess.run([CLI,'exec','--ignore-user-config','--ignore-rules','--skip-git-repo-check','--ephemeral','--sandbox','read-only','--json','-m',self.model,*FLAGS,'-'],cwd=self.cwd,env=self.env,input=prompt.encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=240)
        raw = result.stdout.decode('utf8',errors='replace')
        events = [json.loads(line) for line in raw.splitlines() if line.startswith('{')]
        public = [event for event in events if event.get('item',{}).get('type') != 'reasoning']
        f.with_suffix('.events.json').write_text(json.dumps(public,ensure_ascii=False,indent=1),encoding='utf8')
        if result.returncode or not any(e['type']=='turn.completed' for e in events):
            raise RuntimeError('inference service failed: '+str([e for e in public if e['type'] in ['error','turn.failed']])[:500])
        items = [e['item'] for e in events if e['type']=='item.completed']
        if any(i['type'] not in ['agent_message','reasoning','error'] for i in items):
            raise RuntimeError('native tool use invalidates sample')
        return [i['text'] for i in items if i['type']=='agent_message'][-1]

    def close(self):
        self.auth.unlink(missing_ok=True)
        self.temp.cleanup()

if __name__ == '__main__':
    p=Profile(Path('output/context-audit/neutral-check'), 'gpt-5.6-sol')
    try:
        print('Resident context checked', len(p.prompt))
    finally:
        p.close()
