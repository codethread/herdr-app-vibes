import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from walkthrough import hwalk


class WalkTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.code = self.root / "a # %.py"
        self.code.write_bytes(b"import sys\r\n\r\nprint(1)\r\n")
        self.spec = self.code.name + ":2-3"

    def test_demo_still_shows_the_decisions(self):
        walk = hwalk.capture(hwalk.HERE.parent, hwalk.DEMO[0], hwalk.DEMO[1:])
        for token, step in zip(("source.cwd", "entry.created_ms", "origin.created", "marked[0]",
                                "view.peek(", 'run("terminal.peek"'), walk["steps"]):
            self.assertIn(token, step["code"])

    def test_capture_freezes_ranges_and_repeated_files(self):
        data = hwalk.capture(self.root, "Run", [self.spec, "Why", self.code.name + ":1", "Caller"])
        self.code.write_text("changed")
        self.assertEqual(data["steps"][0], dict(path=self.code.name, start=2, end=3, why="Why", code="\nprint(1)"))
        self.assertEqual(data["steps"][1]["code"], "import sys")
        with patch.object(hwalk, "CACHE", self.root / "cache"):
            key = hwalk.save(data)
            target = hwalk.CACHE / key / "walk.json"
            self.assertEqual(json.loads(target.read_bytes()), data)
            self.assertEqual(0, target.stat().st_mode & 0o077)
            self.assertEqual(0, target.parent.stat().st_mode & 0o077)

    def test_invalid_ranges_paths_and_text(self):
        (self.root / "bin").write_bytes(b"a\0")
        (self.root / "external").symlink_to(Path(__file__).resolve())
        for spec in ("bin:1", "external:1", "../bad:1", str(self.code) + ":1",
                     self.code.name + ":0", self.code.name + ":3-1", self.code.name + ":4"):
            with self.subTest(spec=spec), self.assertRaises(ValueError):
                hwalk.capture(self.root, "Test", [spec, "Reason"])
        for pairs in ([], [self.spec], [self.spec, ""], [self.spec, "why"] * 21):
            with self.assertRaises(ValueError):
                hwalk.capture(self.root, "Test", pairs)
        with self.assertRaises(ValueError):
            hwalk.show("herdr", "../../bad", None)

    def test_mount_targets_only_a_known_terminal(self):
        panes = [dict(terminal="t2", pane="p2"), dict(terminal="t1", pane="p1")]
        spaces = dict(spaces=[dict(tabs=[dict(terminals=panes)])])
        with patch.dict(hwalk.os.environ, HC_TERMINAL_ID="t1"), \
             patch("subprocess.check_output", side_effect=lambda _: json.dumps(spaces)), \
             patch("subprocess.run") as run:
            run.return_value.returncode = 0
            hwalk.mount({}, None, "test")
            self.assertEqual(json.loads(run.call_args.args[0][-1]), dict(direction="right", pane="p1"))
            panes.pop()
            hwalk.mount({}, None, "test")
            self.assertEqual(run.call_args.args[0][2], "tab.new")
            hwalk.mount({}, "p2", "test")
            self.assertEqual(json.loads(run.call_args.args[0][-1])["pane"], "p2")

    def test_nvim_mixed_languages_navigation_and_drift(self):
        (self.root / "second.js").write_text("let a = 1;\nlet b = 2;")
        data = hwalk.capture(self.root, "Why 100%?", [self.spec, "Why", "second.js:2", "Use it"])
        self.code.write_text("new\nimport sys\n\nprint(1)\n")
        path = self.root / "input.json"
        path.write_text(json.dumps(data))
        test = self.root / "check.lua"
        test.write_text("""
local function verify()
  local walk = vim.api.nvim_get_current_buf()
  local ns = vim.api.nvim_get_namespaces()
  assert(vim.wo.wrap and not vim.o.write and not vim.bo.modifiable)
  assert(#vim.api.nvim_buf_get_extmarks(0, ns["walk.paint"], 0, -1, {}) > 6)
  local notes = vim.api.nvim_buf_get_extmarks(0, ns["walk.notes"], 0, -1, {details=true})
  assert(vim.inspect(notes):match('now at line 3'))
  vim.cmd('normal o')
  assert(vim.fn.line('.') == 3 and not vim.bo.modifiable)
  vim.cmd('normal b')
  assert(vim.api.nvim_get_current_buf() == walk)
  vim.cmd('normal n')
  assert(vim.fn.getline('.') == 'second.js:2')
  vim.cmd('normal o')
  assert(vim.fn.line('.') == 2 and vim.fn.getline('.') == 'let b = 2;')
  vim.cmd('normal b')
  assert(vim.fn.getline('.') == 'second.js:2')
  vim.cmd('normal p')
  assert(vim.fn.line('.') == 1)
end
local ok, err = pcall(verify)
if not ok then print(err); vim.cmd('cquit 1') end
print('verified')
""")
        result = subprocess.run(["nvim", "--headless", "-u", "NONE", "-i", "NONE", "-n", "-R",
                                 "--cmd", "set nomodeline", "-S", str(hwalk.HERE / "walk.lua"),
                                 "-S", str(test), "-c", "qa!", "--", str(path)],
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("verified", result.stderr + result.stdout)
