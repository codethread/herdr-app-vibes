"""Run with python3 -m unittest discover -s tests -p test_wave_demo.py."""
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from waves import demo


class LakeTest(unittest.TestCase):
    def build(self, bench=False):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        args = SimpleNamespace(bench=bench, mode="under", fps=2)
        return demo.prepare(Path(tmp.name), args)

    def test_preview_keys_resolve_and_wrap_without_losing_the_frame_rate(self):
        home, first = self.build()
        keys = json.loads((home / "keys.json").read_text())

        def apply(layout, key):
            binding = keys["layout:" + layout][key]
            self.assertEqual(binding["command"], "layout.switch")
            target = binding["args"]["name"]
            self.assertTrue((home / "layouts" / (target + ".json")).exists())
            return target

        self.assertEqual(first, "wave-under-2")
        for mode in demo.NAMES:
            for rate in demo.RATES:
                start = demo.name(mode, rate)
                self.assertEqual(apply(apply(start, "up"), "down"), start)
                if mode not in demo.STILLS:
                    self.assertEqual(apply(apply(start, "right"), "left"), start)
        current = first
        for _ in demo.NAMES:
            current = apply(current, "down")
        self.assertEqual(current, first)

    def test_covered_window_requests_one_frame_then_waits_for_underlay(self):
        env = {"HERDR_APP_HOME": "/demo"}
        app = SimpleNamespace(poll=lambda: None)
        state = dict(layout="wave-under-2", tab="lake", errors=[], overlays=[])
        waiting = json.dumps(state)
        ready = json.dumps(dict(state, overlays=["under"]))
        with patch.object(demo.time, "sleep"), patch.object(demo, "command") as command:
            command.side_effect = [waiting, "", waiting, ready]
            demo.wait_ready(env, app, state["layout"])
        command.assert_any_call(env, "herdr-app", "shot", "/demo/ready.png")
        self.assertEqual(command.call_count, 4)

    def test_bench_has_all_assets_and_no_toolbar(self):
        home, first = self.build(bench=True)
        self.assertEqual(first, "wave-static-0")
        for mode in demo.NAMES:
            for rate in ((0,) if mode in demo.STILLS else demo.RATES):
                file = home / "layouts" / (demo.name(mode, rate) + ".json")
                children = json.loads(file.read_text())["children"]
                self.assertNotIn("bar", [node["id"] for node in children])
                if mode in ("bg", "alpha"):
                    frames = children[0]["children"]
                    self.assertEqual(len(frames), 8 * rate)
                    for frame in frames:
                        self.assertTrue((home / frame["background"]["image"]).exists())
                if mode in ("under", "sheet", "gif"):
                    asset = f"g{rate}.gif" if mode == "gif" else f"s{rate}.png"
                    self.assertTrue((home / "mods" / "ripple" / asset).exists())


if __name__ == "__main__":
    unittest.main()
