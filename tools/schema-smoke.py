"""Exercise the release database gate on a disposable, network-isolated MySQL."""
import pathlib
import re
import secrets
import subprocess
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "a5cc270"
SCRIPT = (ROOT / ".github/scripts/deploy-release.sh").read_text(encoding="utf-8")
PROBE = SCRIPT.split("<<'SQL'\n", 1)[1].split("\nSQL\n", 1)[0].encode()


def run(*args, **opts):
    return subprocess.check_output(args, cwd=ROOT, timeout=100, **opts)


def test():
    migrations = sorted((ROOT / "sql/migrations").glob("20261212_0[1-4]_add_*.sql"))
    if [item.name.split("_")[1] for item in migrations] != ["01", "02", "03", "04"]:
        raise RuntimeError("incomplete clinic migrations")
    parts = [item.read_text(encoding="utf-8") for item in migrations]
    init = (ROOT / "sql/01_schema.sql").read_text(encoding="utf-8").split("-- Consolidated clinic migrations\n", 1)
    # Consolidated headings may differ. Compare the SQL in its original order.
    def statements(source):
        return "\n".join(line for line in source.splitlines() if not line.startswith("-- ")).strip()

    if len(init) != 2 or statements(init[1]) != statements("\n".join(parts)):
        raise RuntimeError("fresh schema and incremental migrations have diverged")
    password = secrets.token_hex(20)
    container = run("docker", "run", "--rm", "--network", "none", "--detach",
                    "--tmpfs", "/var/lib/mysql", "-e", "MYSQL_ROOT_PASSWORD=" + password,
                    "mysql:8.4").decode().strip()
    if not re.fullmatch("[0-9a-f]{64}", container):
        raise RuntimeError("missing fixture id")

    def sql(data, *args):
        return run("docker", "exec", "-i", "-e", "MYSQL_PWD=" + password, container,
                   "mysql", "-h127.0.0.1", "-uroot", "--default-character-set=utf8mb4",
                   "--batch", "--skip-column-names", *args, input=data).strip()

    def verify(version):
        actual = sql(PROBE, "yuzhua")
        if actual != str(version).encode():
            raise RuntimeError(f"expected {version}, got {actual!r}")
        print("Schema detector", version)
        if version == 5:
            checks = (ROOT / "sql/checks/clinic-consistency.sql").read_bytes()
            failures = sql(checks, "yuzhua")
            if sql(b"SELECT clinic_id FROM admin_user WHERE username='service01'", "yuzhua") != b"1":
                raise RuntimeError("reception must belong to the original clinic")
            if failures:
                raise RuntimeError(f"data consistency check failed: {failures!r}")

    try:
        for _ in range(100):
            ready = subprocess.run(["docker", "exec", "-e", "MYSQL_PWD=" + password, container,
                                    "mysqladmin", "-uroot", "-h127.0.0.1", "ping"],
                                   capture_output=True, timeout=10)
            if ready.returncode == 0:
                break
            time.sleep(1)
        for name in ("01_schema.sql", "02_data.sql"):
            sql(run("git", "show", f"{BASE}:sql/{name}"))
        verify(4)
        activation = (ROOT / "deploy/upgrade/activate.sh").read_text(encoding="utf-8")
        guard = activation.split("<<'SQL'\n", 1)[1].split("\nSQL\n", 1)[0].encode()
        if int(sql(guard, "yuzhua")) == 0:
            raise RuntimeError("missed active seed accounts before migration")
        for migration in migrations:
            sql(migration.read_bytes(), "yuzhua")
            if migration == migrations[-1]:
                checks = (ROOT / "sql/checks/clinic-consistency.sql").read_bytes()
                if b"reception_scope" not in sql(checks, "yuzhua"):
                    raise RuntimeError("unscoped reception account passed the upgrade guard")
                sql(activation.split("<<'SQL'\n")[2].split("\nSQL\n", 1)[0].encode(), "yuzhua")
            verify(5 if migration == migrations[-1] else 0)
        for name in ("01_schema.sql", "02_data.sql"):
            sql((ROOT / "sql" / name).read_bytes())
        verify(5)
        if sql(b"SELECT address FROM clinic WHERE workspace_id=1 AND id=1 AND phone=''", "yuzhua") != "中心路 1 号".encode():
            raise RuntimeError("fresh clinic address or phone is outdated")
        if int(sql(guard, "yuzhua")) == 0:
            raise RuntimeError("missed fresh seed accounts")
        sql(b"UPDATE admin_user SET status=0; UPDATE sys_user SET status=0;", "yuzhua")
        if sql(guard, "yuzhua") != b"0":
            raise RuntimeError("disabled seed accounts rejected")
    finally:
        run("docker", "stop", container)


if __name__ == "__main__":
    test()
