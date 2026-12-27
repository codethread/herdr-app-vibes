import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

from walkthrough.zed_view import open_zed


def step(path, start, code):
    return dict(path=path, start=start, end=start + code.count("\n"),
                code=code, why=f"Follow {start}")


class ZedViewTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name).resolve()
        self.guide = self.directory / "Walkthrough.md"
        self.root = self.directory / "checkout #2"
        self.root.mkdir()

    def launch(self, steps, *targets):
        walk = dict(version=1, title="Why these changes?", root=str(self.root), steps=steps)
        with patch("walkthrough.zed_view.subprocess.run") as run:
            open_zed(walk, self.directory)
        run.assert_called_once_with(["zed", "--new", *targets, str(self.guide)], check=True)
        return self.guide.read_text(encoding="utf-8")

    def test_revisit_file_with_distinct_links_but_one_positioned_tab(self):
        a = self.root / "a (1).py"
        b = self.root / "λ.js"
        a.write_bytes(b"before\r\nfirst\r\nsecond\r\nlast\r\n")
        b.write_text("other")
        guide = self.launch([step(a.name, 2, "first\nsecond"), step(b.name, 1, "other"),
                             step(a.name, 4, "last")],
                            str(self.root), f"{a}:2:1", f"{b}:1:1")
        self.assertIn("## 1. [a (1).py:2–3][1]", guide)
        self.assertIn("Follow 2\n\n```py\nfirst\nsecond\n```", guide)
        for i, (path, line) in enumerate([(a, 2), (b, 1), (a, 4)], 1):
            self.assertIn(f"[{i}]: {quote(str(path))}#L{line}", guide)
        self.assertEqual(set(self.root.iterdir()), {a, b})
        self.assertEqual(self.guide.stat().st_mode & 0o077, 0)

    def test_missing_moved_and_escaped_sources_keep_only_the_snapshot(self):
        (self.root / "drift").write_text("new\nold\n")
        outside = self.directory / "outside"
        outside.write_text("secret")
        (self.root / "escaped").symlink_to(outside)
        guide = self.launch([step("drift", 1, "old"), step("gone", 1, "deleted"),
                             step("escaped", 1, "secret"), step("drift", 3, "")])
        self.assertEqual(guide.count("Snapshot only"), 4)
        self.assertIn("\nold\n", guide)
        self.assertNotIn("#L", guide)

    def test_agent_prose_and_code_cannot_add_markdown_images(self):
        code = "```\n![remote](https://example.org/image)"
        item = step("doc.md", 1, code)
        item["why"] = "![remote](https://example.org/image)\nnext"
        guide = self.launch([item])
        self.assertIn(r"!\[remote\](https://example.org/image) next", guide)
        self.assertIn(f"````md\n{code}\n````", guide)
