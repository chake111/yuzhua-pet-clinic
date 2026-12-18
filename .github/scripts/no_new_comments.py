import subprocess
import sys
from collections import Counter
from functools import cache
from pathlib import PurePosixPath

from tree_sitter_language_pack import get_parser


LANGUAGES = {
    ".java": "java", ".ts": "typescript", ".tsx": "tsx", ".vue": "vue",
    ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript",
    ".css": "css", ".html": "html", ".xml": "xml", ".sql": "sql",
    ".py": "python", ".sh": "bash", ".yaml": "yaml", ".yml": "yaml",
    "dockerfile": "dockerfile",
}
parser = cache(get_parser)


def language(path):
    file = PurePosixPath(path)
    return LANGUAGES.get((file.suffix or file.name).lower())


def comments(lang, source, offset=0):
    stack = [parser(lang).parse(source).root_node]
    while stack:
        node = stack.pop()
        row = offset + node.start_point.row
        if node.type.lower() in {"comment", "line_comment", "block_comment", "marginalia"}:
            if lang in {"bash", "python"} and node.start_byte == 0 and node.text.startswith(b"#!"):
                continue
            yield row + 1, node.text
        elif node.type == "raw_text" and lang in {"vue", "html"}:
            embedded = "css" if node.parent.type == "style_element" else "typescript"
            yield from comments(embedded, node.text, row)
        else:
            stack.extend(reversed(node.named_children))


def violations(lang, before, after):
    existing = Counter(value for _, value in comments(lang, before))
    for line, value in comments(lang, after):
        if existing[value]:
            existing[value] -= 1
        else:
            yield line


def git(*args):
    return subprocess.check_output(["git", *args])


def check(base, head="HEAD"):
    changes = iter(git("diff", "--name-status", "-z", "-M", "--diff-filter=AMRT",
                       base, head, "--").decode().split("\0"))
    count = 0
    for status in changes:
        if not status:
            break
        old = next(changes)
        path = next(changes) if status.startswith("R") else old
        lang = language(path)
        if not lang:
            continue
        before = b""
        if status != "A" and language(old) == lang:
            before = git("show", f"{base}:{old}")
        after = git("show", f"{head}:{path}")
        for line in violations(lang, before, after):
            print(f"{path}:{line} 禁止新增或改写注释，请移除注释或将说明写入文档。")
            count += 1
    print(f"新增或改写的注释共 {count} 处")
    return bool(count)


if __name__ == "__main__":
    sys.exit(check(sys.argv[1]))
