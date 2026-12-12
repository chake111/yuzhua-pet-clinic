"""Capture or verify the exact production image set under the 2C2G budget."""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess
import time

LIMITS = {"db": 420, "backend": 560, "rabbitmq": 240, "seaweedfs": 200,
          "redis": 96, "mock-pay-gateway": 64, "web": 64}
COMPOSE = ["docker", "compose", "--env-file", ".env", "--env-file", ".release.env",
           "-f", "compose.yaml", "-f", "compose.v5.yaml"]
SECONDS = 7200


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def fingerprint(sha):
    check(re.fullmatch("[a-f0-9]{40}", sha), "invalid commit")
    configs = json.loads(output(*COMPOSE, "config", "--format", "json"))["services"]
    images = {}
    for name, limit in LIMITS.items():
        config = configs[name]
        ref = config["image"]
        check(re.search("@sha256:[a-f0-9]{64}$", ref), f"pin image digest for {name}")
        check(int(config["mem_limit"]) == limit * 1024 * 1024, f"unexpected memory budget for {name}")
        check(config.get("deploy", {}).get("replicas", 1) == 1, f"unexpected replica count for {name}")
        images[name] = ref
    files = [pathlib.Path("compose.yaml"), pathlib.Path("compose.v5.yaml"), pathlib.Path("compose.v5-budget.yaml")]
    files.extend(sorted(pathlib.Path("sql/migrations").glob("20261212_v5_*.sql")))
    check(len(files) >= 7, "missing migration files")
    hashes = {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
    return {"commit": sha, "images": images, "limitsMiB": LIMITS, "sha256": hashes}


def sample(images, verify_cgroup=False):
    containers = {}
    cpu = 0
    for name, image in images.items():
        ids = output(*COMPOSE, "ps", "-q", name).splitlines()
        check(len(ids) == 1, f"expected one running instance for {name}")
        info = json.loads(output("docker", "inspect", ids[0]))[0]
        state = info["State"]
        check(state["Running"] and not state["OOMKilled"] and info["RestartCount"] == 0,
              f"{name} exited, restarted or OOM")
        check(state.get("Health", {}).get("Status") == "healthy", f"{name} not healthy")
        check(info["HostConfig"]["Memory"] == LIMITS[name] * 1024 * 1024, f"{name} runtime memory mismatch")
        if verify_cgroup:
            limit = info["HostConfig"]["NanoCpus"]
            check(limit > 0, f"{name} lacks a CPU limit")
            cpu += limit
        check(info["Image"] == output("docker", "image", "inspect", "--format", "{{.Id}}", image),
              f"{name} runtime image mismatch")
        containers[name] = ids[0]
    check(cpu <= 2_000_000_000, "aggregate CPU limit exceeds two cores")
    return containers


def verify(proof, expected):
    check(proof.get("candidate") == expected, "candidate differs from tested release")
    check(0 < proof.get("cpuCount", 0) <= 2 and 0 < proof.get("memoryBytes", 0) <= 2 * 1024**3,
          "test environment must be capped at two CPUs and two GiB")
    check(proof.get("elapsed", 0) >= SECONDS and proof.get("samples", 0) >= 2,
          "need two hours of health samples")
    check(proof.get("maxGapSeconds", 9999) <= 120, "health monitoring interrupted")


def record(expected):
    cpu, memory = map(int, output("docker", "info", "--format", "{{.NCPU}} {{.MemTotal}}").split())
    limited = cpu > 2 or memory > 2 * 1024**3
    started = previous = time.monotonic()
    initial = sample(expected["images"], limited)
    count, elapsed, gap = 1, 0, 0
    while elapsed < SECONDS:
        time.sleep(30)
        check(initial == sample(expected["images"], limited), "service replaced during run")
        current = time.monotonic()
        gap = max(gap, current - previous)
        check(gap <= 120, "health monitoring interrupted")
        elapsed, previous, count = int(current - started), current, count + 1
    return {"candidate": expected, "elapsed": elapsed, "samples": count, "maxGapSeconds": gap,
            "cpuCount": 2 if limited else cpu, "memoryBytes": sum(LIMITS.values()) * 1024**2 if limited else memory,
            "limitSource": "cgroups" if limited else "host"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["record", "check", "running"])
    parser.add_argument("sha")
    parser.add_argument("proof", type=pathlib.Path)
    args = parser.parse_args()
    candidate = fingerprint(args.sha)
    if args.action == "record":
        with args.proof.open("x", encoding="utf-8") as handle:
            json.dump(record(candidate), handle, indent=2)
    else:
        verify(json.loads(args.proof.read_text(encoding="utf-8")), candidate)
        if args.action == "running":
            sample(candidate["images"])
