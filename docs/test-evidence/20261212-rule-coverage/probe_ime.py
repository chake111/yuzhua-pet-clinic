"""Negative control against a local production build. No files in dist are changed."""
import functools
import http.server
import re
import subprocess
import threading
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[3]
DIST = ROOT / 'frontend/dist'
BUNDLE, = DIST.glob('assets/ConsultPanel-*.js')
SCRIPT, MATCHES = re.subn(
    rb'\|\|[A-Za-z_$][\w$]*\.isComposing\|\|', b'||false||', BUNDLE.read_bytes()
)
if MATCHES != 1:
    raise SystemExit('Expected a single IME guard in the compiled consult panel')


class Preview(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == '/assets/' + BUNDLE.name:
            self.send_response(200)
            self.send_header('Content-Type', 'application/javascript')
            self.send_header('Content-Length', str(len(SCRIPT)))
            self.end_headers()
            self.wfile.write(SCRIPT)
            return
        if not Path(self.translate_path(path)).is_file():
            self.path = '/index.html'
        try:
            super().do_GET()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128


with Server(('127.0.0.1', 0), functools.partial(Preview, directory=DIST)) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        result = subprocess.run(
            ['node', 'frontend/tests/design-rules.browser.mjs', f'http://127.0.0.1:{server.server_port}'],
            cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120
        )
    finally:
        server.shutdown()
output = result.stdout.decode('utf-8', errors='replace').replace(ROOT.as_uri() + '/', '')
print(output, end='')
if result.returncode == 0 or not all(marker in output for marker in (
    'ERR_ASSERTION', "'' !== '输入法草稿'", 'at verifyConsult ('
)):
    raise SystemExit('Expected the draft-preservation assertion to fail')
print('PASS: removing the IME guard caused the expected draft assertion to fail')
