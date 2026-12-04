import argparse
import ast
from pathlib import Path
from textwrap import dedent

from comment_lint import comment_nodes, git, language, parser_for, read


def syntax(source, lang):
    if lang == "powershell":
        kept = source.splitlines(keepends=True)
        for start, end, _, _ in reversed(list(comment_nodes(source, lang))):
            line = source.count(b"\n", 0, start)
            raw = source[start:end]
            if kept[line].strip() == raw and not (line and kept[line - 1].rstrip().endswith(b"`")):
                del kept[line]
        return b"".join(kept)
    if lang == "python":
        return ast.dump(ast.parse(source, type_comments=True))
    if lang in {"git-pattern", "requirements"}:
        return [s for s in source.splitlines() if s.strip() and not s.lstrip().startswith(b"#")]
    root = parser_for("yaml" if lang == "workflow" else lang).parse(source).root_node

    def visit(node):
        if node.type == "comment" or node.type.endswith("_comment"):
            return None
        if lang == "workflow" and node.type == "block_scalar":
            pair = node.parent
            while pair and pair.type == "block_node":
                pair = pair.parent
            key = pair.child_by_field_name("key") if pair else None
            if key is None or key.text != b"run":
                return node.type, node.text
            shells = {"bash": "bash", "sh": "bash", "pwsh": "powershell",
                      "powershell": "powershell", "python": "python", "python3": "python"}
            lang_name = "bash"
            for sibling in pair.parent.named_children:
                sibling_key = sibling.child_by_field_name("key")
                if sibling_key and sibling_key.text == b"shell":
                    value = sibling.child_by_field_name("value")
                    lang_name = value.text.decode().strip("'\"").split()[0]
            header, _, body = node.text.partition(b"\n")
            if lang_name not in shells or header.startswith(b">"):
                return node.type, node.text
            script = dedent(body.decode()).encode()
            return node.type, header, syntax(script, shells[lang_name])
        if lang == "html" and node.type == "raw_text" and node.parent:
            embedded = {"script_element": "javascript", "style_element": "css"}.get(node.parent.type)
            if embedded:
                return node.type, syntax(node.text, embedded)
        if lang == "javascript" and node.type == "jsx_expression":
            if all(c.type == "comment" for c in node.named_children):
                return None
        if not node.children:
            return node.type, node.text
        children = [v for c in node.children if (v := visit(c)) is not None]
        return node.type, children

    return visit(root)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("base")
    args = parser.parse_args()
    files = git("diff", "--no-renames", "--diff-filter=M", "--name-only", "-z", args.base)
    checked = 0
    failures = []
    for file in filter(None, files.decode().split("\0")):
        lang = language(file)
        if not lang or Path(file).suffix in {".js", ".mjs", ".cjs", ".jsx"}:
            continue
        before, after = read(file, args.base), read(file, None)
        if not any(comment_nodes(before, lang)):
            continue
        if syntax(before, lang) != syntax(after, lang):
            failures.append(file)
        checked += 1
    for file in failures:
        print(f"{file} changed parsed content")
    print(f"{checked} additional source/config files compared, {len(failures)} differences")
    return bool(failures)


if __name__ == "__main__":
    raise SystemExit(main())
