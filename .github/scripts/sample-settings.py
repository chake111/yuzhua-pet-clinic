"""Provision only a brand new, version-locked three-clinic sample database."""
import json
import pathlib
import re
import secrets
import sys
import hashlib
import tarfile

REPOS = {"db": ("MYSQL", "mysql"), "redis": ("REDIS", "redis"),
         "rabbitmq": ("MQ", "rabbitmq"), "seaweedfs": ("STORAGE", "chrislusf/seaweedfs")}


def settings(candidate, project):
    if not re.fullmatch(r"yz-sample-[0-9]+-[0-9]+", project):
        raise ValueError("unexpected sample project")
    keys = ("YUZHUA_DB_PASSWORD", "YUZHUA_MYSQL_ROOT_PASSWORD", "YUZHUA_JWT_SECRET",
            "SPRING_DATA_REDIS_PASSWORD", "SPRING_RABBITMQ_PASSWORD", "MOCK_GATEWAY_SECRET",
            "YUZHUA_STORAGE_ACCESS_KEY", "YUZHUA_STORAGE_SECRET_KEY")
    env = {key: secrets.token_hex(24) for key in keys}
    for service, (name, repo) in REPOS.items():
        image = candidate["images"][service]
        if not re.fullmatch(re.escape(repo) + r"@sha256:[0-9a-f]{64}", image):
            raise ValueError(f"unexpected {service} image")
        env[f"YUZHUA_{name}_IMAGE"] = image
    origin = "https://yuzhua-petclinic.top"
    env.update(COMPOSE_PROJECT_NAME=project, YUZHUA_MYSQL_VOLUME=project + "_mysql_data",
               YUZHUA_UPLOADS_VOLUME=project + "_uploads_data", YUZHUA_STORAGE_PUBLIC_ORIGIN=origin,
               YUZHUA_ALLOWED_ORIGINS=origin, YUZHUA_PAYMENT_CHANNEL="MOCK", YUZHUA_JIT_TIER="1",
               YUZHUA_BOOKING_PREDEDUCT="false", YUZHUA_INFRASTRUCTURE_ENABLED="true")
    return env


def rotate(rows, accounts):
    updates = {}
    for line in rows.strip().splitlines():
        table, user, hashed = line.split("\t")
        if ((table, user) in updates or table not in ("admin_user", "sys_user") or not re.fullmatch(r"[A-Za-z0-9_]{1,32}", user)
                or not re.fullmatch(r"\$2[aby]\$1[0-4]\$[./A-Za-z0-9]{53}", hashed)):
            raise ValueError("invalid sample password hash")
        updates[(table, user)] = hashed
    if (not updates or len(set(updates.values())) != len(updates)
            or set(updates) != {tuple(row.split("\t")) for row in accounts.splitlines()}):
        raise ValueError("sample account list differs from the tested release")
    sql = ["START TRANSACTION;"]
    for (table, user), hashed in updates.items():
        sql.append(f"UPDATE {table} SET password='{hashed}', token_version=token_version+1 WHERE username='{user}';")
    return "\n".join([*sql, "COMMIT;"])


def files(stream):
    result = {}
    with tarfile.open(fileobj=stream, mode="r|*") as archive:
        for item in archive:
            if item.isdir():
                continue
            if not item.isfile():
                raise ValueError("unexpected upload type")
            key = pathlib.PurePosixPath(item.name)
            if key.is_absolute() or ".." in key.parts or key in result:
                raise ValueError("unexpected upload path")
            digest = hashlib.sha256()
            with archive.extractfile(item) as data:
                for chunk in iter(lambda: data.read(65536), b""):
                    digest.update(chunk)
            result[key] = digest.digest()
    return result


if __name__ == "__main__":
    folder = pathlib.Path(sys.argv[2])
    if sys.argv[1] == "settings":
        data = settings(json.loads((folder / "proof.json").read_text())["candidate"], sys.argv[3])
        with open(".env", "x") as file:
            for key, value in data.items():
                file.write(f"{key}={value}\n")
    elif sys.argv[1] == "files":
        with (folder / "uploads.tar").open("rb") as original:
            if files(original) != files(sys.stdin.buffer):
                sys.exit("restored uploads differ")
    elif sys.argv[1] == "rotate":
        print(rotate((folder / "hashes").read_text(), sys.stdin.read()))
    else:
        sys.exit("unknown operation")