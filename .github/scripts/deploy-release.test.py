import hashlib
import json
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
import textwrap
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
COMMIT = "a" * 40
PATHS = ["compose.yaml", "deploy/settings"]
SERVICES = ("backend", "web")


def refs(version):
    return [f"ghcr.io/chake111/yuzhua-{service}@sha256:{version * 63}{index}"
            for index, service in enumerate(SERVICES)]


DOCKER = """#!/usr/bin/env python3
import os, re, sys
from pathlib import Path

args = sys.argv[1:]
state = Path(os.environ["DOCKER_STATE"])
run = state.joinpath("running")
pulled = state.joinpath("pulled")
repo = "ghcr.io/chake111/yuzhua-"
service_names = ["backend", "web"]

if args[0] == "pull":
    with pulled.open("a") as output:
        print(args[1], file=output)
elif args[:2] == ["image", "inspect"]:
    value = args[-1]
    if "RepoDigests" in args[3]:
        if state.joinpath("no-digest").exists():
            sys.exit(1)
        index = int(value[-1])
        print(repo + service_names[index] + "@" + value)
    else:
        if value not in pulled.read_text().splitlines():
            sys.exit(1)
        print(value.split("@")[1])
elif args[0] == "inspect":
    print(run.read_text().splitlines()[service_names.index(args[-1])])
elif args[0] == "compose":
    if "exec" in args:
        print((state / "schema").read_text())
    elif "ps" in args:
        print(args[-1])
    else:
        image_refs = []
        for arg in args[1:]:
            if arg.endswith("/refs") or arg == ".release.env" or arg.endswith("compose.override.yaml"):
                text = Path(arg).read_text()
                image_refs = re.findall(r"ghcr.io/[^\\s]+@sha256:[a-f0-9]{64}", text)
        assert len(image_refs) == 2, args
        if "config" in args:
            print("\\n".join(image_refs))
        elif "up" in args:
            if state.joinpath("fail-up").exists() and image_refs[0] == state.joinpath("fail-up").read_text():
                sys.exit(1)
            run.write_text("\\n".join(ref.split("@")[1] for ref in image_refs))
else:
    sys.exit(2)
"""


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.deploy = self.root / "deploy-root"
        self.deploy.mkdir()
        self.state = self.root / "docker-state"
        self.state.mkdir()
        (self.state / "running").write_text("\n".join(ref.split("@")[1] for ref in refs("a")))
        (self.deploy / ".env").write_text("YUZHUA_DB_PASSWORD=local-fixture\n")
        (self.deploy / "operator-file").write_text("keep\n")
        self.make_release(self.deploy, "a")
        self.base_compose = (self.deploy / "compose.yaml").read_bytes()

        bin_path = self.root / "bin"
        bin_path.mkdir()
        (bin_path / "docker").write_text(DOCKER)
        (bin_path / "sleep").write_text("#!/usr/bin/env bash\nexit 0\n")
        for command in bin_path.iterdir():
            command.chmod(0o755)

        state = self.state

        class SmokeHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                code = 200
                fail_smoke = state / "fail-smoke"
                if fail_smoke.exists() and (state / "running").read_text().startswith(fail_smoke.read_text()):
                    code = 503
                payload = {"status": "UP"} if "readiness" in self.path else {"code": code}
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps(payload).encode())

            def log_message(self, _fmt, *_args):
                return

        server = ThreadingHTTPServer(("127.0.0.1", 0), SmokeHandler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.env = {
            **os.environ,
            "PATH": f"{bin_path}:{os.environ['PATH']}",
            "DEPLOY_PATH": str(self.deploy),
            "DOCKER_STATE": str(self.state),
            "IMAGE_TAG": COMMIT,
            "SMOKE_BASE_URL": f"http://127.0.0.1:{server.server_port}",
        }

    def make_release(self, root, version):
        (root / "deploy").mkdir(exist_ok=True)
        compose = root / "compose.yaml"
        compose.write_text(f"# {version}\nservices:\n  backend:\n    image: backend:local\n  web:\n    image: web:local\n")
        (root / "deploy/settings").write_text(version)
        checksum = hashlib.sha256(compose.read_bytes()).hexdigest()
        (root / ".deploy-manifest.json").write_text(json.dumps({
            "schemaVersion": 1, "paths": PATHS, "commit": COMMIT, "composeSha256": checksum,
        }))
        return checksum

    def stage(self, attempt, version):
        release_id = f"{os.getpid()}-{attempt}"
        incoming = Path(f"/tmp/yuzhua-release-{release_id}")
        incoming.mkdir(mode=0o700)
        self.addCleanup(shutil.rmtree, incoming)
        candidate = self.root / f"candidate-{attempt}"
        candidate.mkdir()
        checksum = self.make_release(candidate, version)
        (incoming / "compose.sha256").write_text(checksum + "\n")
        (incoming / "paths").write_text("\n".join(PATHS) + "\n")
        shutil.copyfile(candidate / ".deploy-manifest.json", incoming / "manifest.json")
        shutil.copyfile(SCRIPTS / "deploy-sync.sh", incoming / "deploy-sync.sh")
        (incoming / "refs").write_text("".join(f"YUZHUA_{service.upper()}_IMAGE={ref}\n"
                                               for service, ref in zip(SERVICES, refs(version))))
        with tarfile.open(incoming / "bundle.tgz", "w:gz") as bundle:
            for path in PATHS:
                bundle.add(candidate / path, arcname=path)
        return incoming, release_id

    def phase(self, phase, stage, success=True):
        result = subprocess.run(["bash", SCRIPTS / "deploy-release.sh", phase, *stage],
                                env=self.env, text=True, capture_output=True, timeout=30)
        self.assertEqual(result.returncode == 0, success, msg=result.stdout + result.stderr)
        return result.stdout

    def assert_version(self, version):
        self.assertEqual((self.deploy / "deploy/settings").read_text(), version)
        self.assertEqual((self.state / "running").read_text().splitlines(),
                         [ref.split("@")[1] for ref in refs(version)])
        self.assertEqual((self.deploy / ".env").read_text(), "YUZHUA_DB_PASSWORD=local-fixture\n")
        self.assertEqual((self.deploy / "operator-file").read_text(), "keep\n")

    def require_clinic_schema(self, stage, version):
        (self.state / "schema").write_text(str(version))
        path = stage[0] / "manifest.json"
        manifest = json.loads(path.read_text())
        manifest["requiredDatabaseVersion"] = 5
        path.write_text(json.dumps(manifest))

    def test_infrastructure_flag_rejects_legacy_releases_and_takes_precedence_over_old_name(self):
        env = self.deploy / ".env"
        for attempt, flag in enumerate(("YUZHUA_INFRASTRUCTURE_ENABLED", "YUZHUA_V5_ENABLED"), 1):
            env.write_text(f"{flag}=true\n")
            self.phase("activate", self.stage(attempt, "b"), success=False)
            self.assertFalse((self.deploy / ".release-snapshots/pending").exists())
        env.write_text("YUZHUA_V5_ENABLED=true\nYUZHUA_INFRASTRUCTURE_ENABLED=false\n")
        self.phase("activate", self.stage(3, "b"))
        self.assertEqual((self.deploy / "deploy/settings").read_text(), "b")

    def test_showcase_validates_previous_release_before_stopping_services(self):
        script = (SCRIPTS / "deploy-release.sh").read_text(encoding="utf8")
        functions = script[script.index("prepare_showcase()"):script.index("seal_showcase()")]
        baseline = self.deploy / ".release-snapshots/12-1"
        baseline.mkdir(parents=True)
        (baseline.parent / "v5-live").write_text(COMMIT)
        (self.deploy / ".env").write_text("YUZHUA_PAYMENT_CHANNEL=MOCK\n")
        shutil.copyfile(self.deploy / ".deploy-manifest.json", baseline / ".deploy-manifest.json")
        for target in (self.deploy / ".release.env", baseline / "refs"):
            target.write_text("old\n")
        (baseline / "sql/migrations").mkdir(parents=True)
        (baseline / "sql/01_schema.sql").write_text("schema")
        upgrade = self.deploy / "deploy/upgrade"
        upgrade.mkdir()
        (upgrade / "gate.py").write_text("import sys\nassert sys.argv[1] in ('running','check')")
        evidence = {"rollbackCommit": COMMIT, "hq": ["1:admin"],
                    "candidate": {"runtime": {"YUZHUA_SHOWCASE_ENABLED": "true"}}}
        for attempt, (previous, schema) in enumerate([("b" * 40, "schema"), (COMMIT, "changed"), (COMMIT, "schema")], 1):
            incoming, _ = self.stage(attempt, "b")
            (incoming / "showcase.json").write_text(json.dumps({**evidence, "rollbackCommit": previous}))
            (baseline / "sql/01_schema.sql").write_text(schema)
            with tarfile.open(incoming / "bundle.tgz", "w:gz") as bundle:
                bundle.add(baseline / "sql", arcname="sql")
                bundle.add(upgrade, arcname="deploy/upgrade")
            (baseline / "sql/01_schema.sql").write_text("schema")
            result = subprocess.run(["bash", "-euc", functions + """
                current_db=5
                incoming=$1
                baseline=.release-snapshots/12-1
                infrastructure_enabled() { return 0; }
                match_images() { return 0; }
                prepare_showcase
            """, "test", incoming], cwd=self.deploy, env=self.env, text=True, capture_output=True)
            self.assertEqual(result.returncode == 0, attempt == 3, result.stderr)
            self.assertEqual((baseline.parent / "v5-compatible").exists(), attempt == 3)
            self.assertEqual((self.deploy / ".release.env").read_text(), "old\n")
        self.assertIn("YUZHUA_SHOWCASE_ENABLED=true", (incoming / "refs").read_text())

    def test_rollback_uses_only_the_overlay_declared_by_the_snapshot(self):
        script = (SCRIPTS / "deploy-release.sh").read_text(encoding="utf8")
        functions = script[script.index("infrastructure_file()"):script.index("smoke() {")]
        manifest = self.deploy / ".deploy-manifest.json"
        data = json.loads(manifest.read_text())
        names = ["compose.infrastructure.yaml", "compose.v5.yaml"]
        for name in names:
            (self.deploy / name).write_text("services: {}")
        for declared in ([names[0]], [names[1]], [], names):
            manifest.write_text(json.dumps({**data, "paths": [*PATHS, *declared]}))
            result = subprocess.run(["bash", "-ec", functions + "\ninfrastructure_file"],
                                    cwd=self.deploy, capture_output=True, text=True)
            self.assertEqual(result.returncode == 0, len(declared) == 1, result.stderr)
            if len(declared) == 1:
                self.assertEqual(result.stdout.strip(), declared[0])

    def test_reject_candidate_requiring_new_schema_when_migrations_disabled(self):
        for attempt, version in enumerate((0, 4), start=1):
            candidate = self.stage(attempt, "b")
            self.require_clinic_schema(candidate, version)
            self.phase("activate", candidate, success=False)
            self.assert_version("a")
            self.assertFalse((self.deploy / ".release-snapshots/pending").exists())

    def test_initialized_clinic_schema_accepts_new_release(self):
        candidate = self.stage(1, "b")
        self.require_clinic_schema(candidate, 5)
        self.phase("activate", candidate)
        self.assert_version("b")

    def test_partial_migration_keeps_maintenance_on_rollback(self):
        candidate = self.stage(1, "b")
        self.phase("activate", candidate)
        (self.deploy / ".release-snapshots/v5-migrating").write_text(COMMIT)
        self.phase("rollback", candidate, success=False)
        self.assert_version("b")
        self.assertTrue((self.deploy / ".release-snapshots/pending").exists())

    def test_ssh_activation_returns_only_the_image_report(self):
        ids = [ref.split("@")[1] for ref in refs("b")]
        report = {service: {"expected": image, "actual": image} for service, image in zip(SERVICES, ids)}
        bin_path = self.root / "bin"
        (bin_path / "ssh").write_text("""#!/usr/bin/env bash
case "${!#}" in
    *'docker login'*) read -r token; printf 'Login Succeeded\\n' ;;
    *'deploy-release.sh'*) printf '%s\\n' "$TEST_IMAGE_REPORT" ;;
esac
""")
        (bin_path / "scp").write_text("#!/usr/bin/env bash\nexit 0\n")
        for command in ("ssh", "scp"):
            (bin_path / command).chmod(0o755)

        env = dict(self.env, GITHUB_RUN_ID="1", GITHUB_RUN_ATTEMPT="1",
                   RUNNER_TEMP=str(self.root), SSH_USER="fixture", SSH_HOST="fixture",
                   GHCR_PULL_TOKEN="fixture", TEST_IMAGE_REPORT=json.dumps(report))
        result = subprocess.run(["bash", SCRIPTS / "ssh-release.sh", "activate"],
                                env=env, text=True, capture_output=True, timeout=10)

        self.assertEqual(result.returncode, 0, msg=result.stderr)
        self.assertEqual(result.stdout.strip(), json.dumps(report))
        self.assertIn("Login Succeeded", result.stderr)

    def test_preflight_reads_only_a_consistent_committed_snapshot(self):
        def inspect():
            return subprocess.run(["bash", SCRIPTS.parents[1] / "tools/lib/read-release.sh", self.deploy],
                                  env=self.env, text=True, capture_output=True, timeout=10)

        stage = self.stage(1, "b")
        self.phase("activate", stage)
        self.assertNotEqual(inspect().returncode, 0)
        self.phase("commit", stage)
        report = inspect()
        labels = [ref.split("@")[1] for ref in refs("b")]
        self.assertEqual(report.returncode, 0, msg=report.stderr)
        self.assertEqual(report.stdout.splitlines(), [COMMIT, *[label for label in labels for _ in range(3)]])
        self.assert_version("b")
        (self.deploy / ".release.env").write_text("YUZHUA_BACKEND_IMAGE=changed\n")
        self.assertNotEqual(inspect().returncode, 0)

    def test_unverifiable_baseline_stops_before_switch(self):
        (self.state / "no-digest").touch()
        self.phase("activate", self.stage(1, "b"), success=False)
        self.assert_version("a")
        self.assertFalse((self.deploy / ".release-snapshots/pending").exists())
        self.assertEqual((self.deploy / "compose.yaml").read_bytes(), self.base_compose)

    def test_rollback_stops_before_pulling_or_replacing_files_when_candidate_manifest_is_missing(self):
        candidate = self.stage(1, "b")
        self.phase("activate", candidate)
        snapshots = self.deploy / ".release-snapshots"
        (snapshots / f"switch-{candidate[1]}" / "candidate-manifest.json").unlink()
        pulled = self.state / "pulled"
        previous_pulls = pulled.read_bytes()

        self.phase("rollback", candidate, success=False)

        self.assertEqual(pulled.read_bytes(), previous_pulls)
        self.assert_version("b")
        self.assertTrue((snapshots / "pending").exists())

    def test_first_smoke_failure_then_failure_after_a_successful_release(self):
        failed = self.stage(1, "b")
        (self.state / "fail-smoke").write_text(refs("b")[0].split("@")[1])
        self.phase("activate", failed)
        self.phase("commit", failed, success=False)
        self.phase("rollback", failed)
        self.assert_version("a")
        self.assertEqual((self.deploy / "compose.yaml").read_bytes(), self.base_compose)
        self.assertFalse((self.deploy / ".release.env").exists())
        (self.state / "fail-smoke").unlink()

        healthy = self.stage(2, "b")
        report = json.loads(self.phase("activate", healthy))
        self.assertEqual(report["backend"]["actual"], refs("b")[0].split("@")[1])
        self.phase("commit", healthy)
        self.assertEqual((self.deploy / ".last-good").readlink(),
                         Path(".release-snapshots") / healthy[1])

        failed_again = self.stage(3, "c")
        (self.state / "fail-up").write_text(refs("c")[0])
        self.phase("activate", failed_again, success=False)
        (self.deploy / ".release-snapshots" / f"switch-{failed_again[1]}" / "candidate-paths").unlink()
        (self.state / "pulled").unlink()
        self.phase("rollback", failed_again)
        self.assert_version("b")
        self.assertEqual(set((self.state / "pulled").read_text().splitlines()), set(refs("b")))
        self.assertFalse((self.deploy / ".release-snapshots/pending").exists())


class WorkflowSmokeTest(unittest.TestCase):
    def test_public_smoke_rejects_each_broken_entry_response(self):
        workflow = (SCRIPTS.parent / "workflows/deploy.yml").read_text(encoding="utf8")
        self.assertEqual(workflow.count("smoke_check() {"), 1)
        start = workflow.index("smoke_check() {")
        function = workflow[start:workflow.index("\n          }", start)] + "\n}"
        fake = r"""
        curl() {
            local header='' body='' path="${!#}" policy
            while (( $# )); do
              case "$1" in
                -D) header=$2; shift ;;
                -o) body=$2; shift ;;
              esac
              shift
            done
            case "$path" in
              */api/actuator/health*) echo '{"status":"UP"}'; return ;;
              */healthz|*/demo) return ;;
              */demo-preload.json) if [[ $BAD == manifest ]]; then echo 404; else echo 200; fi; return ;;
              */assets/index-test.js) kind=js; policy=immutable ;;
              */) kind=html; policy=no-cache
                 if [[ $BAD == entry ]]; then echo '<html>'; else echo '<script src="/assets/index-test.js"></script>'; fi | gzip > "$body" ;;
              *) return 1 ;;
            esac
            [[ $BAD == "$kind-gzip" ]] || echo 'Content-Encoding: gzip' >> "$header"
            [[ $BAD == "$kind-cache" ]] || echo "Cache-Control: $policy" >> "$header"
            if [[ $BAD == "$kind-code" ]]; then echo 503; else echo 200; fi
        }
        """
        for defect in ["", "manifest", "entry", "html-code", "js-code", "html-cache", "js-cache", "html-gzip", "js-gzip"]:
            with self.subTest(defect=defect), tempfile.TemporaryDirectory() as tmp:
                result = subprocess.run(["bash", "-c", fake + "\n" + function + "\nsmoke_check"],
                                        cwd=tmp, env=dict(os.environ, BAD=defect, TMPDIR=tmp),
                                        capture_output=True, text=True)
                self.assertEqual(result.returncode, 1 if defect else 0, result.stderr)

    def test_deploy_workflow_bash_syntax(self):
        lines = (SCRIPTS.parent / "workflows/deploy.yml").read_text(encoding="utf8").splitlines()
        checked = 0
        for index, line in enumerate(lines):
            match = re.fullmatch(r"( *(?:- )?)run: *(.*)", line)
            if not match:
                continue
            script = match[2]
            if script.startswith("|"):
                body = []
                for row in lines[index + 1:]:
                    if row.strip() and len(row) - len(row.lstrip()) <= len(match[1]):
                        break
                    body.append(row)
                script = textwrap.dedent("\n".join(body))
            with self.subTest(line=index + 1):
                self.assertTrue(script.strip())
                result = subprocess.run(["bash", "-n"], input=script, capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stderr)
            checked += 1
        self.assertGreater(checked, 0)


if __name__ == "__main__":
    unittest.main()
