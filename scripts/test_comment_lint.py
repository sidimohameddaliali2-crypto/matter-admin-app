import contextlib
import io
from pathlib import Path
import subprocess
import tempfile
import unittest

from comment_lint import check, inventory


class CommentTest(unittest.TestCase):
    def test_strings_and_physical_lines(self):
        code = b"const url = 'https://a'; // inline\nconst view = <div>\n  {/* label */}\n</div>;\n/* one\n * two */\n"
        rows, lines = inventory(code, "javascript")
        self.assertEqual([r[0] for r in rows], [1, 3, 5])
        self.assertEqual(lines, {3, 5, 6})

    def test_languages(self):
        for lang, code in {
            "bash": b"#!/bin/sh\necho '# literal'\n# remove\n",
            "python": b"#!/usr/bin/python\ns = '# literal'\n# remove\n",
            "powershell": b"$s = '# literal'\n\n# remove\n",
            "yaml": b"body: |\n  # literal\n# remove\n",
            "sql": b"SELECT '-- literal';\n\n-- remove\n",
            "css": b'p::after { content: "/* literal */"; }\n\n/* remove */\n',
            "dockerfile": b"FROM node\nRUN echo '# literal'\n# remove\n",
            "html": b'<script>const s = "//";</script>\n<style>p{color:red}</style>\n<!-- remove -->\n',
            "xml": b'<svg data-value="url(#id)">\n</svg>\n<!-- remove -->\n',
            "workflow": b"run: |\n  echo '# literal'\n  # remove\n",
            "git-pattern": b"build/\n\\#literal\n# remove\n",
        }.items():
            with self.subTest(lang=lang):
                rows, lines = inventory(code, lang)
                self.assertEqual([r[0] for r in rows], [3])
                self.assertEqual(lines, {3})


class RatchetTest(unittest.TestCase):
    def test_removal_cannot_pay_for_another_comment(self):
        with tempfile.TemporaryDirectory() as folder, contextlib.chdir(folder):
            def git(*args):
                subprocess.run(["git", *args], check=True, capture_output=True)

            def outcome():
                with contextlib.redirect_stdout(io.StringIO()):
                    return check("HEAD")

            git("init")
            source = Path("source.js")
            source.write_text("// old\n// keep\nexport const value = 1;\n")
            git("add", ".")
            git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                "commit", "-m", "baseline")
            source.write_text("// keep\nexport const value = 1;\n")
            self.assertEqual(outcome(), 0)
            source.write_text("// new\n// keep\nexport const value = 1;\n")
            self.assertEqual(outcome(), 1)
            source.write_text("// keep\n// keep\nexport const value = 1;\n")
            self.assertEqual(outcome(), 1)
            git("restore", "source.js")
            git("mv", "source.js", "renamed.js")
            self.assertEqual(outcome(), 0)
            Path("new.js").write_text("// old\n")
            self.assertEqual(outcome(), 1)


if __name__ == "__main__":
    unittest.main()
