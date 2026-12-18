import re
import subprocess
import sys
from functools import cache
from pathlib import Path

from tree_sitter_language_pack import get_parser


LANGUAGES = {
    ".java": "java", ".ts": "typescript", ".tsx": "tsx", ".vue": "vue",
    ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript",
    ".css": "css", ".html": "html", ".xml": "xml", ".sql": "sql",
    ".py": "python", ".sh": "bash", ".yaml": "yaml", ".yml": "yaml",
    "dockerfile": "dockerfile", ".jsx": "javascript", ".mts": "typescript",
    ".cts": "typescript", ".bash": "bash", ".jsonc": "javascript", ".json": "javascript",
    ".conf": "bash", ".env.example": "bash", ".gitattributes": "hash",
    ".gitignore": "hash", ".dockerignore": "hash", "codeowners": "hash",
}
parser = cache(get_parser)
MYSQL_TOKENS = re.compile(
    rb"""'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.|"")*"|`(?:[^`]|``)*`"""
    rb"""|(?P<comment>\#[^\n]*|--(?=\s|$)[^\n]*|/\*.*?(?:\*/|$))""",
    re.DOTALL,
)


def language(path):
    file = Path(path)
    return LANGUAGES.get(file.name.lower()) or LANGUAGES.get(file.suffix.lower())


def comments(lang, source, offset=0):
    if lang == "sql":
        for token in MYSQL_TOKENS.finditer(source):
            if token.lastgroup == "comment":
                yield source.count(b"\n", 0, token.start()) + 1
        return
    if lang == "hash":
        for line, value in enumerate(source.splitlines(), 1):
            if value.lstrip().startswith(b"#"):
                yield line
        return
    stack = [parser(lang).parse(source).root_node]
    while stack:
        node = stack.pop()
        row = offset + node.start_point.row
        if node.type.lower() in {"comment", "line_comment", "block_comment", "marginalia"}:
            if lang in {"bash", "python"} and node.start_byte == 0 and node.text.startswith(b"#!"):
                continue
            yield row + 1
        elif node.type == "raw_text" and lang in {"vue", "html"}:
            embedded = "css" if node.parent.type == "style_element" else "typescript"
            yield from comments(embedded, node.text, row)
        else:
            stack.extend(reversed(node.named_children))


def check():
    tracked = subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")
    count = scanned = 0
    for path in tracked:
        lang = language(path)
        if not lang:
            continue
        scanned += 1
        for line in comments(lang, Path(path).read_bytes()):
            print(f"{path}:{line} 禁止代码注释，请将说明写入文档。")
            count += 1
    print(f"全量检查 {scanned} 个文件，共发现 {count} 处注释")
    return count > 0 or scanned == 0


if __name__ == "__main__":
    sys.exit(check())
