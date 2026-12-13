"""Verify upgrade evidence checks and first activation with an isolated fake compose process."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("gate", ROOT / "deploy/upgrade/gate.py")
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
SHA = "a" * 40


class GateTest(unittest.TestCase):
    def setUp(self):
        self.expected = {"commit": SHA, "images": {"db": "mysql@sha256:" + "a" * 64}}
        self.proof = {"candidate": self.expected, "elapsed": 300, "samples": 6, "maxGapSeconds": 65,
                      "cpuCount": 2, "memoryBytes": 2 * 1024**3}

    def test_evidence_is_bound_to_candidate_duration_and_sample_continuity(self):
        gate.verify(self.proof, self.expected)
        for change in ({"elapsed": 299}, {"samples": 1}, {"maxGapSeconds": 121}, {"cpuCount": 4},
                       {"candidate": {**self.expected, "images": {}}}, {"candidate": {"commit": "b" * 40}}):
            with self.assertRaises(SystemExit):
                gate.verify({**self.proof, **change}, self.expected)

    def test_duration_must_fit_the_sample_count_and_largest_interval(self):
        gate.verify({**self.proof, "samples": 4, "maxGapSeconds": 120}, self.expected)
        for change in ({"samples": 2}, {"samples": 3, "maxGapSeconds": 120},
                       {"samples": 12}, {"samples": 6.5}, {"maxGapSeconds": 0}):
            with self.subTest(change=change), self.assertRaises(SystemExit):
                gate.verify({**self.proof, **change}, self.expected)

    def test_evidence_and_runtime_use_only_public_settings(self):
        env = {"JAVA_TOOL_OPTIONS": "-XX:TieredStopAtLevel=1", "YUZHUA_PAYMENT_CHANNEL": "AUTO",
               "YUZHUA_BOOKING_PREDEDUCT": "false", "YUZHUA_PAYMENT_ENABLED": "true",
               "YUZHUA_RATE_LIMIT_ENABLED": "true", "YUZHUA_REDIS_ENABLED": "true", "YUZHUA_MQ_ENABLED": "true",
               "YUZHUA_STORAGE_ENABLED": "true", "ALIPAY_PRIVATE_KEY": "private-key-value"}
        settings = gate.runtime_settings(env)
        self.assertNotIn("private-key-value", json.dumps(settings))
        self.assertEqual(settings, gate.runtime_settings({**env, "ALIPAY_PRIVATE_KEY": "changed"}))
        candidate = {"images": {"backend": SHA}, "runtime": settings}
        for key, value in (("YUZHUA_BOOKING_PREDEDUCT", "true"),
                           ("YUZHUA_PAYMENT_CHANNEL", "MOCK"), ("JAVA_TOOL_OPTIONS", "-XX:TieredStopAtLevel=4")):
            changed = {**env, key: value}
            self.assertNotEqual(settings, gate.runtime_settings(changed))
            info = {"Config": {"Env": [f"{k}={v}" for k, v in changed.items()]}}
            with patch.object(gate, "output", side_effect=["one", json.dumps([info])]), self.assertRaises(SystemExit):
                gate.sample(candidate)

    def test_measurement_begins_when_all_services_first_pass(self):
        clock = [0]

        def inspect(*_):
            clock[0] += 10
            return {"db": "one"}

        def sleep(seconds):
            clock[0] += seconds

        with patch.object(gate, "output", return_value="4 4294967296"), \
                patch.object(gate, "sample", side_effect=inspect), \
                patch.object(gate.time, "monotonic", side_effect=lambda: clock[0]), \
                patch.object(gate.time, "sleep", side_effect=sleep):
            proof = gate.record(self.expected)
            self.assertEqual((proof["elapsed"], proof["samples"]), (320, 9))
            gate.verify(proof, self.expected)
            proof = gate.record(self.expected, soak=True)
        self.assertEqual(proof["elapsed"], 7200)
        self.assertEqual(proof["samples"], 181)
        self.assertEqual(proof["maxGapSeconds"], 40)
        gate.verify(proof, self.expected)

    def test_live_checks_reject_oom_restart_unhealthy_image_drift_and_budget_drift(self):
        info = {"State": {"Running": True, "OOMKilled": False, "Health": {"Status": "healthy"}},
                "RestartCount": 0, "Image": SHA, "HostConfig": {"Memory": 420 * 1024 * 1024}}
        with patch.object(gate, "output", side_effect=["one", json.dumps([info]), SHA]):
            self.assertEqual(gate.sample(self.expected), {"db": "one"})
        for change in ({"State": {**info["State"], "OOMKilled": True}}, {"RestartCount": 1},
                       {"State": {**info["State"], "Health": {"Status": "unhealthy"}}},
                       {"HostConfig": {"Memory": 123}}, {"Image": "wrong"}):
            with patch.object(gate, "output", side_effect=["one", json.dumps([{**info, **change}]), SHA]):
                with self.assertRaises(SystemExit):
                    gate.sample(self.expected)

    def test_release_preflight_never_activates_or_restores(self):
        workflow = (ROOT / ".github/workflows/deploy.yml").read_text()
        for step in workflow.split("      - name: ")[1:]:
            if any(f"ssh-release.sh {action}" in step for action in ("activate", "commit", "rollback")):
                self.assertIn("!inputs.preflight_only", step)
        with tempfile.TemporaryDirectory() as root:
            state = Path(root) / ".release-snapshots"
            state.mkdir()
            (state / ".lock").touch()
            (state / "pending").touch()
            result = subprocess.run(["bash", ROOT / ".github/scripts/release-preflight.sh", root],
                                    capture_output=True, timeout=5)
            self.assertNotEqual(result.returncode, 0)
            self.assertTrue((state / "pending").exists())

    def test_missing_seal_or_backup_never_executes_mutations(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)
            state = folder / ".release-snapshots"
            state.mkdir()
            docker = folder / "docker"
            docker.write_text('#!/bin/sh\necho "$@" >> actions\ncase "$*" in *--skip-column-names*) read -r first; case "$first" in SELECT*) echo "1:admin";; *) echo "$SEEDED";; esac;; esac\n')
            (folder / ".env").write_text("")
            docker.chmod(0o700)
            gate_script = folder / "deploy/upgrade/gate.py"
            gate_script.parent.mkdir(parents=True)
            gate_script.write_text("pass")
            migrations = folder / "sql/migrations"
            migrations.mkdir(parents=True)
            scripts = sorted((ROOT / "sql/migrations").glob("20261212_0[1-4]_add_*.sql"))
            for number, script in enumerate(scripts, 1):
                (migrations / script.name).write_text(f"SELECT {number};")
            env = dict(os.environ, PATH=f"{root}:{os.environ['PATH']}")
            cmd = ["bash", str(ROOT / "deploy/upgrade/activate.sh"), SHA, "4"]

            def execute():
                return subprocess.run(cmd, cwd=folder, env=env, capture_output=True, timeout=10)

            self.assertNotEqual(execute().returncode, 0)
            (state / "v5-sealed").write_text(SHA)
            self.assertNotEqual(execute().returncode, 0)
            self.assertFalse((folder / "actions").exists())
            (state / "v5-backup.sha256").write_bytes(subprocess.check_output(
                ["sha256sum", ".release-snapshots/v5-sealed"], cwd=folder))
            env["SEEDED"] = "1"
            self.assertNotEqual(execute().returncode, 0)
            self.assertFalse((state / "v5-migrating").exists())
            self.assertNotIn("stop backend", (folder / "actions").read_text())
            env["SEEDED"] = "0"
            hq = state / f"v5-hq-{SHA}"
            hq.write_text("1:admin\n2:service01")
            self.assertNotEqual(execute().returncode, 0)
            self.assertNotIn("stop backend", (folder / "actions").read_text())
            hq.write_text("1:admin")
            self.assertEqual(execute().returncode, 0)
            self.assertEqual((state / "v5-live").read_text().strip(), SHA)
            self.assertEqual((folder / "actions").read_text().count("--default-character-set=utf8mb4"), 4)
            self.assertEqual(execute().returncode, 0)
            applied = state / f"v5-{SHA}-applied.sha256"
            legacy = applied.read_text()
            for part, script in zip("abcd", scripts, strict=True):
                legacy = legacy.replace(script.name, f"20261212_v5_{part}.sql")
            applied.write_text(legacy)
            self.assertEqual(execute().returncode, 0)
            self.assertEqual(applied.read_text(), legacy)
            (migrations / scripts[0].name).write_text("SELECT 0;")
            self.assertNotEqual(execute().returncode, 0)
            self.assertEqual((folder / "actions").read_text().count("--default-character-set=utf8mb4"), 4)


if __name__ == "__main__":
    unittest.main()
