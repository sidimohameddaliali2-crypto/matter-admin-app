import argparse
import ast
from pathlib import Path

from comment_lint import comment_nodes, git, language, parser_for, read


def syntax(source, lang):
    if lang == "python":
        return ast.dump(ast.parse(source, type_comments=True))
    if lang in {"git-pattern", "requirements"}:
        return [s for s in source.splitlines() if s.strip() and not s.lstrip().startswith(b"#")]
    root = parser_for("yaml" if lang == "workflow" else lang).parse(source).root_node
    def visit(node):
        if node.type == "comment" or node.type.endswith("_comment"):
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
    for file in filter(None, files.decode().split("\0")):
        lang = language(file)
        if not lang or Path(file).suffix in {".js", ".mjs", ".cjs", ".jsx"}:
            continue
        before, after = read(file, args.base), read(file, None)
        if not any(comment_nodes(before, lang)):
            continue
        if syntax(before, lang) != syntax(after, lang):
            raise SystemExit(f"{file} changed parsed content")
        checked += 1
    print(f"{checked} additional source/config files compared")


if __name__ == "__main__":
    main()
