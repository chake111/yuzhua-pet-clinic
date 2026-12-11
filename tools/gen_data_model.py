import io
import re
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "sql", "01_schema.sql")
OUT = os.path.join(ROOT, "output", "数据模型.md")

CREATE_RE = re.compile(
    r"CREATE TABLE `(\w+)` \(\n(.*?)\n\) ENGINE = InnoDB[^;]*?COMMENT = '((?:[^']|'')*)';",
    re.S)
COL_RE = re.compile(r"^\s*`(\w+)`\s+([A-Za-z]+(?:\([\d,]+\))?)\s*(.*)$")
COMMENT_RE = re.compile(r"COMMENT\s+'((?:[^']|'')*)'")
DEFAULT_RE = re.compile(r"DEFAULT\s+(NULL|'(?:[^']|'')*'|[\w()]+(?:\s+CURRENT_TIMESTAMP)?)\b")
KEY_RE = re.compile(r"^\s*(PRIMARY KEY|UNIQUE KEY|KEY)\s+(?:`(\w+)`\s*)?\(([^)]*)\)")
FK_RE = re.compile(r"\b([a-z_]+)\.id\b")
HEAD_RE = re.compile(r"^--\s*(\d+)\.\s*`?(\w+)`?\s+(.*)$")

def parse(path):
    text = io.open(path, encoding="utf-8").read()
    tables = []
    for m in CREATE_RE.finditer(text):
        name, body, tcomment = m.group(1), m.group(2), m.group(3)
        preface = text[:m.start()]
        title = ""
        for h in HEAD_RE.finditer(preface):
            if h.group(2) == name:
                title = h.group(3).strip()
        cols, uniq, idx = [], {}, {}
        for line in body.split("\n"):
            k = KEY_RE.match(line)
            if k:
                kind, kname, kcols = k.group(1), k.group(2) or "", \
                    k.group(3).replace("`", "").replace(" ", "")
                if kind == "PRIMARY KEY":
                    uniq["PRIMARY"] = kcols
                elif kind == "UNIQUE KEY":
                    uniq[kname] = kcols
                else:
                    idx[kname] = kcols
                continue
            c = COL_RE.match(line)
            if not c:
                continue
            col, typ, rest = c.group(1), c.group(2), c.group(3)
            cm = COMMENT_RE.search(rest)
            dm = DEFAULT_RE.search(rest)
            cols.append({
                "name": col,
                "type": typ,
                "null": "否" if "NOT NULL" in rest else "是",
                "default": (dm.group(1) if dm else "-").replace("CURRENT_TIMESTAMP", "当前时间"),
                "comment": cm.group(1).replace("''", "'") if cm else "",
            })
        tables.append({"table": name, "title": title, "comment": tcomment.replace("''", "'"),
                       "cols": cols, "uniq": uniq, "idx": idx})
    return tables


def logical_fks(tables):
    rows = []
    for t in tables:
        for c in t["cols"]:
            m = FK_RE.search(c["comment"])
            if not (c["name"].endswith("_id") or m):
                continue
            rows.append((t["table"], c["name"], "是" if c["null"] == "否" else "否",
                         m.group(1) if m else "（注释未注明）", c["comment"]))
    return rows


def main():
    tables = parse(SRC)
    out = []
    a = out.append
    a("# 数据模型说明")
    a("")
    ncol = sum(len(t["cols"]) for t in tables)
    a("由 `sql/01_schema.sql` 生成，共 %d 张表、%d 个字段。" % (len(tables), ncol))
    a("")
    a("## 表清单")
    a("")
    a("| # | 表 | 中文名 | 字段 | 唯一键 | 普通索引 | 逻辑删除 |")
    a("| --- | --- | --- | --- | --- | --- | --- |")
    for i, t in enumerate(tables, 1):
        u = "、".join("`%s`" % k for k in t["uniq"] if k != "PRIMARY") or "—"
        x = "、".join("`%s`" % k for k in t["idx"]) or "—"
        a("| %d | `%s` | %s | %d | %s | %s | %s |" % (
            i, t["table"], (t["title"] or t["comment"]).split("(")[0].strip(), len(t["cols"]), u, x,
            "是" if any(c["name"] == "deleted" for c in t["cols"]) else "否"))
    a("")
    a("## 逻辑外键一览")
    a("")
    a("认列两种：列名以 `_id` 结尾，或注释里点了 `表名.id`（后者含 `publish_by`、`moderate_by`、`hidden_by` "
      "这类记责任人的列）。`目标表` 取自注释；注释没写的标为未注明，由服务层的归属校验负责。")
    a("")
    a("| 所在表 | 列 | 必填 | 目标表 | 注释 |")
    a("| --- | --- | --- | --- | --- |")
    for r in logical_fks(tables):
        a("| `%s` | `%s` | %s | %s | %s |" % (r[0], r[1], r[2], "`%s`" % r[3], r[4]))
    a("")
    a("## 逐表字段")
    a("")
    for i, t in enumerate(tables, 1):
        a("### %d. `%s` %s" % (i, t["table"], t["title"] or t["comment"]))
        a("")
        if t["comment"] and t["title"]:
            a("> %s" % t["comment"])
            a("")
        a("| 列 | 类型 | 可空 | 默认 | 注释 |")
        a("| --- | --- | --- | --- | --- |")
        for c in t["cols"]:
            a("| `%s` | %s | %s | %s | %s |" % (
                c["name"], c["type"], c["null"], c["default"], c["comment"].replace("|", "/")))
        a("")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    io.open(OUT, "w", encoding="utf-8", newline="\n").write("\n".join(out) + "\n")
    print("已生成 %s：%d 张表 / %d 字段 / %d 个逻辑外键列" % (
        os.path.relpath(OUT, ROOT), len(tables), ncol, len(logical_fks(tables))))


if __name__ == "__main__":
    main()
