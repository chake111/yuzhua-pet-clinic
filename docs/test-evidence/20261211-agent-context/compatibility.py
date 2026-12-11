"""Post-registration follow-up; these observations do not change the scores."""
import concurrent.futures
import json
from trial import docker, HERE, INDEX, POOL

cases=['0099-01-01T00:00:00Z','0000-02-29T23:59:00+0800','2024-02-29t12:00:00Z','2026-02-30t12:00:00Z','2026-02-30T12:00:00Z']
script="import {parseClinicTimestamp as parse} from './frontend/src/utils/clinicTime.ts'; console.log(JSON.stringify("+json.dumps(cases)+".map(parse)))"
def replay(item):
    name,root=item
    code,text=docker(root,['--input-type=module','-e',script])
    if code: raise RuntimeError(text)
    return name,json.loads(text)
if __name__=='__main__':
    items=[('base',POOL/'snapshot')]+[(r['id'],POOL/r['id']/'project') for r in INDEX['runs']]
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex: result=dict(ex.map(replay,items))
    (HERE/'compatibility.json').write_text(json.dumps({'inputs':cases,'milliseconds':result},indent=2),encoding='utf8')
    print(result)
