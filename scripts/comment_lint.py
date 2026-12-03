import argparse
import bisect
import json
import re
import subprocess
import sys
from collections import Counter
from functools import cache
from pathlib import Path

from tree_sitter_language_pack import get_parser


LANGUAGES = {
    ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript",
    ".jsx": "javascript", ".ts": "typescript", ".tsx": "tsx",
    ".css": "css", ".html": "html", ".svg": "xml", ".sql": "sql",
    ".sh": "bash", ".ps1": "powershell", ".py": "python",
    ".yml": "yaml", ".yaml": "yaml",
}
FILENAMES = {
    "Dockerfile": "dockerfile", ".gitignore": "git-pattern", "CODEOWNERS": "git-pattern",
    "requirements.txt": "requirements", "temp.txt": "javascript", "deliveries.js.bak": "javascript",
}
parser_for = cache(get_parser)


def git(*args):
    return subprocess.check_output(["git", *args])


def language(path):
    name = Path(path)
    if path.startswith(".github/workflows/") and name.suffix in {".yaml", ".yml"}:
        return "workflow"
    if name.name.endswith("-requirements.txt"):
        return "requirements"
    return FILENAMES.get(name.name, LANGUAGES.get(name.suffix.lower()))


def comment_nodes(source, lang):
    if lang == "git-pattern":
        for match in re.finditer(rb"(?m)^#[^\r\n]*", source):
            yield match.start(), match.end(), match.start(), match.end()
        return
    root = parser_for("yaml" if lang == "workflow" else lang).parse(source).root_node
    stack = [root]
    while stack:
        node = stack.pop()
        kind = node.type.lower()
        start, end = node.start_byte, node.end_byte
        if kind == "comment" or kind.endswith("_comment") or kind == "marginalia":
            if start == 0 and source.startswith(b"#!") and lang in {"bash", "python", "javascript"}:
                continue
            while start < end and source[start:start + 1].isspace():
                start += 1
            while end > start and source[end - 1:end] in {b"\r", b"\n"}:
                end -= 1
            left, right = start, end
            parent = node.parent
            if parent and parent.type == "jsx_expression" and parent.named_child_count == 1:
                left, right = parent.start_byte, parent.end_byte
            yield start, end, left, right
        elif lang == "workflow" and kind == "block_scalar":
            pair = node.parent
            while pair is not None and pair.type == "block_node":
                pair = pair.parent
            key = pair.child_by_field_name("key") if pair and pair.type == "block_mapping_pair" else None
            if key is not None and key.text == b"run":
                body = source.find(b"\n", start, end) + 1
                if body > start:
                    shell = "bash"
                    for sibling in pair.parent.named_children:
                        sibling_key = sibling.child_by_field_name("key")
                        if sibling_key and sibling_key.text == b"shell":
                            value = sibling.child_by_field_name("value")
                            shell_name = value.text.decode().strip("'\"").split()[0] if value and value.text else ""
                            shell = {"pwsh": "powershell", "powershell": "powershell",
                                     "python": "python", "python3": "python"}.get(shell_name, "bash")
                    for bounds in comment_nodes(source[body:end], shell):
                        yield tuple(body + value for value in bounds)
        elif kind == "raw_text" and lang == "html":
            tag = node.parent.type
            embedded = {"script_element": "javascript", "style_element": "css"}.get(tag)
            if embedded:
                for bounds in comment_nodes(source[start:end], embedded):
                    yield tuple(start + value for value in bounds)
        else:
            stack.extend(reversed(node.named_children))


def inventory(source, lang):
    starts = [0, *(m.end() for m in re.finditer(b"\n", source))]
    rows = []
    candidates = set()
    masked = bytearray(source)
    for start, end, left, right in comment_nodes(source, lang):
        if end <= start:
            continue
        line = bisect.bisect_right(starts, start)
        raw = source[start:end]
        rows.append((line, start, end, raw))
        first = bisect.bisect_right(starts, left)
        last = bisect.bisect_right(starts, right - 1)
        candidates.update(range(first, last + 1))
        masked[left:right] = re.sub(rb"[^\r\n]", b" ", source[left:right])
    lines = masked.split(b"\n")
    removable = {n for n in candidates if not lines[n - 1].strip()}
    return rows, removable


def paths(ref):
    if ref:
        data = git("ls-tree", "-r", "-z", "--name-only", ref)
    else:
        data = git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
    return [s.decode() for s in data.split(b"\0") if s]


def read(path, ref):
    return git("show", f"{ref}:{path}") if ref else Path(path).read_bytes()


def audit(ref, output):
    files = comments = physical = 0
    for path in paths(ref):
        lang = language(path)
        if not lang or (not ref and (not Path(path).is_file() or Path(path).is_symlink())):
            continue
        rows, removable = inventory(read(path, ref), lang)
        files += 1
        comments += len(rows)
        physical += len(removable)
        if output:
            print(json.dumps([path, [r[:3] for r in rows], sorted(removable)]), file=output)
    print(f"{files} source files, {comments} comment tokens, {physical} comment-only lines")


def check(base):
    base = git("merge-base", base, "HEAD").decode().strip()
    changed = git("diff", "--name-status", "-z", "--find-renames", base, "--").split(b"\0")
    changed = iter(field.decode() for field in changed if field)
    pairs = []
    for status in changed:
        old = next(changed)
        new = next(changed) if status.startswith("R") else old
        if status != "D":
            pairs.append((old if status != "A" else None, new))
    others = git("ls-files", "-z", "--others", "--exclude-standard")
    pairs.extend((None, path.decode()) for path in others.split(b"\0") if path)
    failures = 0
    for old, new in pairs:
        if not language(new) or Path(new).is_symlink() or not Path(new).is_file():
            continue
        allowed = Counter()
        if old and language(old):
            allowed.update(row[3] for row in inventory(read(old, base), language(old))[0])
        for line, _, _, raw in inventory(read(new, None), language(new))[0]:
            if allowed[raw]:
                allowed[raw] -= 1
            else:
                print(f"{new}:{line}: new code comment")
                failures += 1
    print(f"{failures} new code comments")
    return int(bool(failures))


def main():
    parser = argparse.ArgumentParser()
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--base", help="compare the working tree with the merge base of this ref")
    action.add_argument("--inventory", action="store_true")
    parser.add_argument("--ref", help="inventory a Git revision instead of the working tree")
    parser.add_argument("--output", type=argparse.FileType("w"), help="write inventory positions as JSON lines")
    args = parser.parse_args()
    if args.base:
        return check(args.base)
    audit(args.ref, args.output)
    return 0


if __name__ == "__main__":
    sys.exit(main())
