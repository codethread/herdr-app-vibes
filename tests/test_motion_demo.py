import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from motion import demo


class MotionDemo(unittest.TestCase):
    def test_isolated_home(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with patch.dict("os.environ", HC_SOCKET="existing.sock", HC_TERMINAL_ID="t1"):
                env = demo.environment(root)
            self.assertNotIn("HC_SOCKET", env)
            self.assertNotIn("HC_TERMINAL_ID", env)
            self.assertEqual(env["HERDR_TELEMETRY"], "0")
            home = Path(env["HERDR_APP_HOME"])
            demo.prepare(home, "test")
            self.assertEqual(json.loads((home / "shared.json").read_text())["layout"], "kinetic")
            self.assertEqual(json.loads((home / "keys.json").read_text())["global"]["escape"], "app.quit")

    @unittest.skipUnless(shutil.which("herdr-app"), "requires the native Herdr checker")
    def test_interactions(self):
        with tempfile.TemporaryDirectory(prefix="kinetic-test-", dir="/tmp") as folder:
            root = Path(folder)
            env = demo.environment(root)
            demo.prepare(root / "app", "test")
            mod = root / "app/mods/kinetic"
            (mod / "main.js").rename(mod / "playground.js")
            shutil.copy(Path(__file__).with_name("kinetic-check.js"), mod / "main.js")
            subprocess.run(["herdr-app", "check", str(mod)], env=env, check=True, timeout=20)
