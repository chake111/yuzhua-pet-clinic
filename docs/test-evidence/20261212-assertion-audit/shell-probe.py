from pathlib import Path
import runpy
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]
suite = runpy.run_path(str(ROOT / '.github/scripts/deploy-release.test.py'))['WorkflowSmokeTest']
method = 'test_deploy_workflow_bash_syntax'
source = (ROOT / '.github/workflows/deploy.yml').read_text(encoding='utf-8')
with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp)
    (folder / 'workflows').mkdir()
    target = folder / 'workflows/deploy.yml'
    getattr(suite, method).__globals__['SCRIPTS'] = folder / 'scripts'
    for label, before, after in [('baseline', 'echo "image_tag', 'echo "image_tag'),
                                 ('inline', 'echo "image_tag', 'if echo "image_tag'),
                                 ('multiline', 'smoke_check() {', 'smoke_check() {{')]:
        if source.count(before) != 1:
            raise ValueError(label)
        target.write_text(source.replace(before, after), encoding='utf-8')
        result = unittest.TestResult()
        suite(method).run(result)
        if result.errors or len(result.failures) != int(label != 'baseline'):
            raise ValueError((label, result.failures, result.errors))
        print('PASS 620', label, 'syntax failures', len(result.failures))
