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
           "-f", "compose.yaml", "-f", "compose.infrastructure.yaml"]
MIN_SECONDS = 300
SOAK_SECONDS = 7200
SAMPLE_INTERVAL = 30
MAX_GAP = 120


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def runtime_settings(env):
    # Only publish allowlisted switches. AUTO also depends on sandbox credential readiness.
    settings = {}
    for key in ("YUZHUA_BOOKING_PREDEDUCT", "YUZHUA_PAYMENT_ENABLED",
                "YUZHUA_RATE_LIMIT_ENABLED", "YUZHUA_REDIS_ENABLED", "YUZHUA_MQ_ENABLED", "YUZHUA_STORAGE_ENABLED"):
        check(env.get(key) in ("true", "false"), f"invalid {key}")
        settings[key] = env[key]
    if env.get("YUZHUA_SHOWCASE_ENABLED") == "true":
        settings["YUZHUA_SHOWCASE_ENABLED"] = "true"
        check(env.get("YUZHUA_PAYMENT_CHANNEL") == "MOCK" and settings["YUZHUA_RATE_LIMIT_ENABLED"] == "true",
              "public demo requires simulated payments and rate limits")
    channel = env.get("YUZHUA_PAYMENT_CHANNEL")
    check(channel in ("AUTO", "MOCK", "ALIPAY"), "invalid payment channel")
    settings["YUZHUA_PAYMENT_CHANNEL"] = channel
    notify = env.get("ALIPAY_NOTIFY_URL", "")
    settings["alipayReady"] = all(env.get(key, "").strip() for key in (
        "ALIPAY_APP_ID", "ALIPAY_SELLER_ID", "ALIPAY_PRIVATE_KEY", "ALIPAY_PUBLIC_KEY"
    )) and notify.startswith("https://") and notify.endswith("/payment/callback/alipay")
    tiers = re.findall(r"(?:^|\s)-XX:TieredStopAtLevel=([1-4])(?=\s|$)", env.get("JAVA_TOOL_OPTIONS", ""))
    check(len(tiers) == 1, "invalid JIT tier")
    settings["jitTier"] = tiers[0]
    return settings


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
    files = [pathlib.Path("compose.yaml"), pathlib.Path("compose.infrastructure.yaml"), pathlib.Path("compose.budget.yaml")]
    migrations = sorted(pathlib.Path("sql/migrations").glob("20261212_0[1-4]_add_*.sql"))
    check([item.name.split("_")[1] for item in migrations] == ["01", "02", "03", "04"],
          "incomplete clinic migrations")
    files.extend(migrations)
    hashes = {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
    return {"commit": sha, "images": images, "limitsMiB": LIMITS, "sha256": hashes,
            "runtime": runtime_settings(configs["backend"]["environment"])}


def sample(candidate, verify_cgroup=False):
    containers = {}
    cpu = 0
    for name, image in candidate["images"].items():
        ids = output(*COMPOSE, "ps", "-q", name).splitlines()
        check(len(ids) == 1, f"expected one running instance for {name}")
        info = json.loads(output("docker", "inspect", ids[0]))[0]
        if name == "backend":
            env = dict(item.split("=", 1) for item in info["Config"]["Env"])
            check(runtime_settings(env) == candidate["runtime"], "backend runtime settings differ from evidence")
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
    elapsed, count, gap = (proof.get(key) for key in ("elapsed", "samples", "maxGapSeconds"))
    check(type(elapsed) is int and elapsed >= MIN_SECONDS and type(count) is int and count >= 2,
          "need at least five minutes of health samples")
    check(type(gap) in (int, float) and SAMPLE_INTERVAL <= gap <= MAX_GAP, "health monitoring interrupted")
    # The first observation starts the clock. Each later observation follows a full sleep.
    check((count - 1) * SAMPLE_INTERVAL <= elapsed <= (count - 1) * gap,
          "health sample count and intervals inconsistent with duration")


def record(expected, *, soak=False):
    duration = SOAK_SECONDS if soak else MIN_SECONDS
    cpu, memory = map(int, output("docker", "info", "--format", "{{.NCPU}} {{.MemTotal}}").split())
    limited = cpu > 2 or memory > 2 * 1024**3
    initial = sample(expected, limited)
    started = previous = time.monotonic()
    count, elapsed, gap = 1, 0, 0
    while elapsed < duration:
        time.sleep(SAMPLE_INTERVAL)
        check(initial == sample(expected, limited), "service replaced during run")
        current = time.monotonic()
        gap = max(gap, current - previous)
        check(gap <= MAX_GAP, "health monitoring interrupted")
        elapsed, previous, count = int(current - started), current, count + 1
    return {"candidate": expected, "elapsed": elapsed, "samples": count, "maxGapSeconds": gap,
            "cpuCount": 2 if limited else cpu, "memoryBytes": sum(LIMITS.values()) * 1024**2 if limited else memory,
            "limitSource": "cgroups" if limited else "host"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["record", "check", "running"])
    parser.add_argument("sha")
    parser.add_argument("proof", type=pathlib.Path)
    parser.add_argument("--soak", action="store_true", help="record a two-hour stability run")
    args = parser.parse_args()
    if args.soak and args.action != "record":
        parser.error("--soak only applies to record")
    candidate = fingerprint(args.sha)
    if args.action == "record":
        with args.proof.open("x", encoding="utf-8") as handle:
            json.dump(record(candidate, soak=args.soak), handle, indent=2)
    else:
        verify(json.loads(args.proof.read_text(encoding="utf-8")), candidate)
        if args.action == "running":
            sample(candidate)
