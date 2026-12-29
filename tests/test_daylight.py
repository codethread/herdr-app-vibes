import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from daylight.daylight import Wallpaper, output_size, parse_args, timeline


class DaylightTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.cache = self.home / "data/daylight"
        self.cache.mkdir(parents=True)
        layouts = self.home / "layouts"
        layouts.mkdir()
        base = Path(__file__).resolve().parents[1] / "app/layouts/mac-stats.json"
        shutil.copy(base, layouts)
        self.images = {hour: self.home / f"{hour:02}.jpg" for hour in (0, 8, 19)}
        for image in self.images.values():
            image.touch()
        self.start = 86400 - 6 * 60
        self.plan = timeline([self.home])

    def frame(self, minute):
        return self.plan.frame_at(self.start + minute * 60)[0]

    def test_midnight_and_sparse_hours(self):
        images = self.images
        self.assertEqual(self.plan.images, list(images.values()))
        for minute in range(1, 11):
            self.assertEqual(self.frame(minute), (images[0], images[19], minute))
        self.assertEqual(self.frame(0), (images[19], None, 11))
        for minute in (11, 30, 60, 365):
            self.assertEqual(self.frame(minute), (images[0], None, 11))

    def test_all_hours(self):
        images = [self.home / f"{hour:02}.jpg" for hour in range(24)]
        for path in images:
            path.touch()
        plan = timeline([self.home])
        for hour in range(24):
            top = hour * 3600
            self.assertEqual(plan.frame_at(top)[0], (images[hour], images[hour-1], 6))
            self.assertEqual(plan.frame_at(top + 300)[0], (images[hour], None, 11))

    def test_arbitrary_paths_and_rotation(self):
        a, b = self.home / "morning sky.png", self.home / "山.heic"
        a.touch()
        b.touch()
        plan = timeline([b, a], every=30, fade=8, refresh=2)
        self.assertFalse(plan.daily)
        self.assertEqual(plan.frame_at(0), ((b, None, 5), 26))
        self.assertEqual(plan.frame_at(26), ((a, b, 1), 2))
        self.assertEqual(plan.frame_at(33.5), ((a, b, 4), .5))
        self.assertEqual(plan.frame_at(34), ((a, None, 5), 22))
        self.assertEqual(plan.frame_at(60), ((b, a, 3), 2))
        self.assertEqual(plan.frame_at(6030), ((a, b, 3), 2))
        self.assertEqual(timeline([self.home]).images[-2:], [a, b])

    def test_clock_order_and_zero_fade(self):
        a, b = self.images[0], self.images[8]
        plan = timeline([a, b], at="19:45,06:10", fade=0)
        self.assertTrue(plan.daily)
        self.assertEqual(plan.frame_at(0), ((a, None, 1), 22200))
        self.assertEqual(plan.frame_at(22200)[0], (b, None, 1))
        self.assertEqual(plan.frame_at(71100)[0], (a, None, 1))
        self.assertEqual(timeline([a]).frame_at(7800)[0], (a, None, 11))

    def test_invalid_schedules(self):
        for options in (dict(at="12:00"), dict(at="12:00,12:00"), dict(at="25:00,06:00"),
                        dict(every=0), dict(steps=0), dict(refresh=0), dict(every=20, fade=30)):
            with self.subTest(options=options), self.assertRaises(ValueError):
                timeline([self.images[8], self.images[19]], **options)

    def test_resolution_and_cadence(self):
        args = parse_args(["--demo", "--scale", "0.75", "--fade", "2m", "--refresh", "15s"])
        (self.home / "window.json").write_text('{"bounds":[0,0,800,1200]}')
        self.assertEqual(output_size(self.home, args), (600, 900))
        self.assertEqual((args.fade, args.refresh), (120, 15))
        fixed = parse_args(["--demo", "--size", "1280x720"])
        self.assertEqual(output_size(self.home, fixed), (1280, 720))

    @staticmethod
    def render(args, check):
        for i in range(int(args[7]), int(args[8])+1):
            (args[3] / f"{i}.jpg").touch()

    @patch("daylight.daylight.compile_renderer", return_value="render")
    def test_one_batch_and_cleanup(self, _):
        wallpaper = Wallpaper(self.home, "daylight", self.cache, (100, 100))
        base = wallpaper.base.read_bytes()
        with patch("subprocess.run", side_effect=self.render) as render, patch("builtins.print"):
            for minute in range(1, 13):
                wallpaper.show(*self.frame(minute))
                self.assertTrue(wallpaper.current.is_file())
                self.assertIn(str(wallpaper.current.relative_to(self.home)), wallpaper.path.read_text())
                count = len(list(self.cache.glob("batch-*/*.jpg")))
                self.assertEqual(count, 11 if minute <= 10 else 1)
            render.assert_called_once()
        self.assertEqual(base, wallpaper.base.read_bytes())
        self.assertTrue(all(p.exists() for p in self.images.values()))

    @patch("daylight.daylight.compile_renderer", return_value="render")
    def test_wake_interrupt_and_failed_batch(self, _):
        wallpaper = Wallpaper(self.home, "daylight", self.cache, (100, 100))
        with patch("subprocess.run", side_effect=self.render), patch("builtins.print"):
            wallpaper.show(*self.frame(8))
            wallpaper.prune()
            self.assertEqual(wallpaper.current.name, "8.jpg")
            self.assertEqual(list(self.cache.glob("batch-*/*.jpg")), [wallpaper.current])
            wallpaper.show(*self.frame(548))
        self.assertEqual(wallpaper.destination[0][0], self.images[8])
        previous = wallpaper.path.read_bytes()
        with patch("subprocess.run", side_effect=subprocess.CalledProcessError(1, "render")):
            with self.assertRaises(subprocess.CalledProcessError):
                wallpaper.show(*self.frame(0))
        self.assertEqual(previous, wallpaper.path.read_bytes())
        self.assertTrue(wallpaper.current.is_file())
        self.assertEqual(list(self.cache.glob("batch-*")), [wallpaper.batch])

    @patch("daylight.daylight.compile_renderer", return_value="render")
    def test_foreign_layout_is_untouched(self, _):
        wallpaper = Wallpaper(self.home, "daylight", self.cache, (100, 100))
        wallpaper.path.write_text(json.dumps({"title": "My layout"}))
        with self.assertRaises(ValueError):
            wallpaper.show(*self.frame(0))
        self.assertEqual(json.loads(wallpaper.path.read_text())["title"], "My layout")

    @patch("daylight.daylight.compile_renderer", return_value="render")
    def test_large_batches_edit_and_resize(self, _):
        wall = Wallpaper(self.home, "daylight", self.cache, (100, 100), steps=70,
                         fit="contain", quality=74, opacity=0.5)
        a, b = self.images[0], self.images[8]
        with patch("subprocess.run", side_effect=self.render) as renderer, patch("builtins.print"):
            wall.show(b, a, 1)
            self.assertEqual(len(list(self.cache.glob("batch-*/*.jpg"))), 60)
            wall.show(b, a, 60)
            wall.show(b, a, 61)
            self.assertEqual(len(list(self.cache.glob("batch-*/*.jpg"))), 11)
            wall.show(b, None, 71)
            self.assertEqual(len(list(self.cache.glob("batch-*/*.jpg"))), 1)
            self.assertEqual(renderer.call_count, 2)
            b.write_bytes(b"replacement")
            wall.show(b, None, 71)
            wall.size = (120, 80)
            wall.show(b, None, 71)
            self.assertEqual(renderer.call_count, 4)
            self.assertEqual(renderer.call_args.args[0][4:6], ["74", "contain"])
            self.assertEqual(json.loads(wall.path.read_text())["terminal_opacity"], 0.5)
