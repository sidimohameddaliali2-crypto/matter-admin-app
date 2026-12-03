import unittest

from comment_lint import inventory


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
            "git-pattern": b"build/\n\\#literal\n# remove\n",
        }.items():
            with self.subTest(lang=lang):
                rows, lines = inventory(code, lang)
                self.assertEqual([r[0] for r in rows], [3])
                self.assertEqual(lines, {3})


if __name__ == "__main__":
    unittest.main()
