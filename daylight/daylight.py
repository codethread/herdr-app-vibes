#!/usr/bin/env python3
"""Crossfade local pictures behind Herdr terminals in a copy of mac-stats."""

import argparse
from bisect import bisect_right
from dataclasses import dataclass
import fcntl
import json
import math
import os
from pathlib import Path
import re
import resource
import shutil
import signal
import subprocess
import sys
import tempfile
import time


TITLE = "Daylight (generated)"
PICTURES = Path("/System/Library/Desktop Pictures")
EXTENSIONS = {".jpg", ".jpeg", ".heic", ".heif", ".png", ".webp", ".tif", ".tiff",
              ".avif", ".bmp", ".gif"}
DAY = 86400
BATCH_SIZE = 60


def duration(value):
    match = re.fullmatch(r"(\d+(?:\.\d+)?)([smh]?)", value)
    if not match:
        raise argparse.ArgumentTypeError("use a duration like 15s, 10m or 2h")
    seconds = float(match[1]) * {"": 1, "s": 1, "m": 60, "h": 3600}[match[2]]
    if not math.isfinite(seconds):
        raise argparse.ArgumentTypeError("duration is too large")
    return seconds


def clock_time(value):
    if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value):
        raise ValueError(f"Expected HH:MM, got {value!r}")
    return 3600 * int(value[:2]) + 60 * int(value[3:])


def sources(paths):
    if len(paths) == 1 and paths[0].is_dir():
        paths = sorted((p for p in paths[0].iterdir()
                        if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in EXTENSIONS),
                       key=lambda p: (p.name.casefold(), p.name))
    if not paths:
        raise ValueError("Pass picture paths or a folder containing images")
    for path in paths:
        if not path.is_file():
            raise ValueError(f"No such picture: {path}")
    return paths


@dataclass(frozen=True)
class Timeline:
    images: list
    times: list
    period: float
    daily: bool
    fade: float
    steps: int

    def frame_at(self, seconds):
        """Return (destination, source or None, frame number), seconds to next change."""
        if len(self.images) == 1:
            return (self.images[0], None, self.steps + 1), 60
        # At launch there is no preceding image. Only wrap after the first cycle.
        if not self.daily and seconds < self.times[1] - self.fade / 2:
            return (self.images[0], None, self.steps + 1), self.times[1] - self.fade / 2 - seconds
        # Shift the clock half a fade so each key time sits at the fade's center.
        cursor = (seconds + self.fade / 2) % self.period
        i = bisect_right(self.times, cursor) - 1
        age = (cursor - self.times[i]) % self.period
        if age < self.fade:
            index = min(self.steps, int(age * self.steps / self.fade) + 1)
            return (self.images[i], self.images[i - 1], index), self.fade * index / self.steps - age
        upcoming = self.times[(i + 1) % len(self.times)]
        return (self.images[i], None, self.steps + 1), (upcoming - cursor) % self.period


def timeline(paths, *, every=None, at=None, fade=None, steps=None, refresh=None):
    images = sources(paths)
    if at is not None:
        times = [clock_time(t.strip()) for t in at.split(",")]
        if len(times) != len(images):
            raise ValueError("Supply one --at time per picture")
    elif every is None and len(paths) == 1 and paths[0].is_dir() and all(
            re.fullmatch(r"[01]\d|2[0-3]", p.stem) for p in images):
        times = [int(p.stem) * 3600 for p in images]
    else:
        times = None
    daily = times is not None
    if daily:
        if len(set(times)) != len(times):
            raise ValueError("Duplicate picture times")
        pairs = sorted(zip(times, images))
        times, images = map(list, zip(*pairs))
        period = DAY
    else:
        interval = 3600 if every is None else every
        if interval <= 0:
            raise ValueError("--every must be positive")
        times = [i * interval for i in range(len(images))]
        period = len(images) * interval
    shortest = min(b - a for a, b in zip(times, times[1:] + [period + times[0]]))
    fade = min(600, shortest / 2) if fade is None else fade
    if fade > shortest:
        raise ValueError("The fade cannot be longer than the shortest gap between pictures")
    if refresh is not None:
        if refresh <= 0:
            raise ValueError("--refresh must be positive")
        steps = max(1, math.ceil(fade / refresh))
    steps = 10 if steps is None else steps
    if steps < 1:
        raise ValueError("--steps must be positive")
    return Timeline(images, times, period, daily, fade, steps if fade else 0)


def layout_for(base, image, opacity, fit):
    def find_main(node):
        if node["id"] == "main":
            return node
        for child in node.get("children", []):
            match = find_main(child)
            if match:
                return match

    layout = json.loads(base.read_text())
    layout["title"] = TITLE
    layout["terminal_opacity"] = opacity
    main = find_main(layout)
    if not main:
        raise ValueError(f"No main terminal block in {base}")
    main["background"] = {"image": image, "fit": fit}
    main["content"]["pane"]["background"] = "#00000000"
    # Nonzero gap options normally replace the main block's background.
    for patch in layout["options"]["pane_gaps"]["set"].values():
        patch["main"].pop("background", None)
    return layout


def compile_renderer(cache):
    source = Path(__file__).with_name("render.swift")
    binary = cache / "render"
    if not binary.exists() or binary.stat().st_mtime_ns < source.stat().st_mtime_ns:
        tmp = cache / "render.new"
        subprocess.run(["swiftc", "-O", source, "-o", tmp], check=True)
        tmp.replace(binary)
    return binary


def render(args, batch):
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    start = time.monotonic()
    subprocess.run(args, check=True)
    elapsed = time.monotonic() - start
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    cpu = (after.ru_utime - before.ru_utime) + (after.ru_stime - before.ru_stime)
    frames = list(batch.glob("*.jpg"))
    size = sum(path.stat().st_size for path in frames)
    print(f"{len(frames)} images, {size / 1024:.0f} KiB, {elapsed:.3f}s elapsed, "
          f"{cpu:.3f}s CPU", file=sys.stderr, flush=True)


def version(path):
    stat = path.stat()
    return (path, stat.st_ino, stat.st_size, stat.st_mtime_ns)


class Wallpaper:
    def __init__(self, home, name, cache, size, *, steps=10, quality=82, fit="cover", opacity=0.65):
        self.home, self.cache, self.size = home, cache, size
        self.steps, self.quality, self.fit, self.opacity = steps, quality, fit, opacity
        self.base = home / "layouts/mac-stats.json"
        self.path = home / "layouts" / (name + ".json")
        self.batch = self.current = self.destination = self.origin = None
        self.renderer = compile_renderer(cache)

    def show(self, target, source, index):
        destination = (version(target), self.size)
        origin = version(source) if source else None
        reusable = self.destination == destination and (not origin or self.origin == origin)
        frame = self.batch / f"{index}.jpg" if reusable else None
        if frame and self.current == frame and frame.exists():
            return
        if self.path.exists() and json.loads(self.path.read_text()).get("title") != TITLE:
            raise ValueError(f"Refusing to replace another layout: {self.path}")
        # Keep the old image valid until the complete new batch has succeeded.
        if not frame or not frame.exists():
            batch = Path(tempfile.mkdtemp(prefix="batch-", dir=self.cache))
            # Skip missed steps on wake. Long fades bound disk use by rendering in chunks.
            last = min(index + BATCH_SIZE - 1, self.steps)
            if last == self.steps:
                last += 1
            args = [self.renderer, *map(str, self.size), batch, str(self.quality), self.fit,
                    str(self.steps), str(index), str(last), target]
            if source:
                args.append(source)
            try:
                render(args, batch)
                if not (batch / f"{index}.jpg").is_file():
                    raise ValueError("Renderer produced no frame")
            except BaseException:
                shutil.rmtree(batch)
                raise
            self.batch, self.destination, self.origin = batch, destination, origin
            frame = batch / f"{index}.jpg"
        # Herdr caches image paths, so every batch gets a new directory.
        image = frame.relative_to(self.home).as_posix()
        layout = layout_for(self.base, image, self.opacity, self.fit)
        with tempfile.NamedTemporaryFile(mode="w", dir=self.path.parent, delete=False) as tmp:
            json.dump(layout, tmp, indent=2)
            tmp.write("\n")
        Path(tmp.name).replace(self.path)
        self.current = frame
        self.prune(keep_batch=index <= self.steps)
        print(image, flush=True)

    def prune(self, keep_batch=False):
        # Never remove the displayed frame or files outside this layout's cache.
        for batch in self.cache.glob("batch-*"):
            if not batch.is_dir() or batch.is_symlink():
                continue
            if batch == self.batch and keep_batch:
                continue
            for path in batch.glob("*.jpg"):
                if path.stem.isdecimal() and path != self.current:
                    path.unlink(missing_ok=True)
            if not any(batch.iterdir()):
                batch.rmdir()


def herdr(*args):
    return json.loads(subprocess.check_output(["herdr-app", *args]))


def activate(name):
    # Allow the file watcher to register a newly generated layout.
    time.sleep(0.6)
    herdr("do", "layout.switch", "--name", name)


def demo(wallpaper, plan):
    previous = herdr("status")["layout"]
    source, target = plan.images
    try:
        wallpaper.show(source, None, plan.steps + 1)
        activate(wallpaper.path.stem)
        time.sleep(1)
        for index in range(1, plan.steps + 1):
            wallpaper.show(target, source, index)
            time.sleep(plan.fade / plan.steps)
        wallpaper.show(target, None, plan.steps + 1)
        time.sleep(1)
    finally:
        if herdr("status")["layout"] == wallpaper.path.stem:
            herdr("do", "layout.switch", "--name", previous)
        if wallpaper.current and herdr("status")["layout"] != wallpaper.path.stem:
            wallpaper.path.unlink(missing_ok=True)
            wallpaper.current.unlink(missing_ok=True)
            wallpaper.prune()


def output_size(home, args):
    if args.size:
        width, height = args.size
    else:
        _, _, w, h = json.loads((home / "window.json").read_text())["bounds"]
        width, height = round(w * args.scale), round(h * args.scale)
    if not (1 <= width <= 8192 and 1 <= height <= 8192):
        raise ValueError("Choose a size between 1 and 8192 pixels per side")
    return width, height


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pictures", nargs="*", type=Path, help="folder or ordered picture paths")
    schedule = parser.add_mutually_exclusive_group()
    schedule.add_argument("--demo", action="store_true", help="preview two pictures, then restore Herdr")
    schedule.add_argument("--every", type=duration, help="rotate from launch, e.g. 30m or 2h (default 1h)")
    schedule.add_argument("--at", help="comma-separated local times, one per picture, e.g. 06:30,19:00")
    parser.add_argument("--activate", action="store_true", help="select Daylight once on startup")
    parser.add_argument("--fade", type=duration, help="total transition time (default 10m, 0 to cut)")
    cadence = parser.add_mutually_exclusive_group()
    cadence.add_argument("--refresh", type=duration, help="maximum time between fade steps, e.g. 15s")
    cadence.add_argument("--steps", type=int, help="intermediate blends per transition (default 10)")
    resolution = parser.add_mutually_exclusive_group()
    resolution.add_argument("--scale", type=float, default=1, help="pixels per window point (default 1)")
    resolution.add_argument("--size", help="fixed pixel size, e.g. 1280x800")
    parser.add_argument("--quality", type=int, default=82, help="JPEG quality, 1–100 (default 82)")
    parser.add_argument("--fit", choices=("cover", "contain"), default="cover", help="crop or pad")
    parser.add_argument("--opacity", type=float, default=0.65, help="terminal opacity, 0–1 (default 0.65)")
    args = parser.parse_args(argv)
    if args.size is not None:
        if not re.fullmatch(r"\d+[xX]\d+", args.size):
            parser.error("expected --size WIDTHxHEIGHT")
        args.size = tuple(map(int, args.size.lower().split("x")))
    if not math.isfinite(args.scale) or args.scale <= 0:
        parser.error("--scale must be positive")
    if not (1 <= args.quality <= 100 and 0 <= args.opacity <= 1):
        parser.error("expected --quality 1–100 and --opacity 0–1")
    args.pictures = [p.expanduser() for p in args.pictures]
    if args.demo:
        if args.activate:
            parser.error("--demo already switches layouts temporarily")
        args.pictures = args.pictures or [PICTURES / "Mac Blue.heic", PICTURES / "Mac Pink.heic"]
        args.fade = 10 if args.fade is None else args.fade
        args.every = max(1, args.fade)
    if not args.pictures:
        parser.error("supply pictures, a folder, or --demo")
    return args


def run(wallpaper, plan, args):
    start = time.time()
    select_layout = args.activate
    while True:
        # Evaluate the current position rather than queuing frames after sleep.
        now = time.time()
        if plan.daily:
            local = time.localtime(now)
            seconds = local.tm_hour * 3600 + local.tm_min * 60 + local.tm_sec + now % 1
        else:
            seconds = max(0, now - start)
        frame, delay = plan.frame_at(seconds)
        wallpaper.size = output_size(wallpaper.home, args)
        wallpaper.show(*frame)
        if select_layout:
            activate(wallpaper.path.stem)
            select_layout = False
        # Recheck the clock, window and active files at least once a minute.
        time.sleep(max(0.01, min(delay, 60) - (time.time() - now)))


def main():
    args = parse_args()
    plan = timeline(args.pictures, every=args.every, at=args.at, fade=args.fade,
                    steps=args.steps, refresh=args.refresh)
    if args.demo and len(plan.images) != 2:
        raise ValueError("--demo needs exactly two pictures")
    home = Path(os.environ.get("HERDR_APP_HOME", "~/.config/herdr-app")).expanduser().resolve()
    name = "daylight-demo" if args.demo else "daylight"
    cache = home / "data" / name
    cache.mkdir(parents=True, exist_ok=True)
    with (cache / "lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError(f"{name} is already running")
        wallpaper = Wallpaper(home, name, cache, output_size(home, args), steps=plan.steps,
                              quality=args.quality, fit=args.fit, opacity=args.opacity)
        try:
            if args.demo:
                demo(wallpaper, plan)
            else:
                run(wallpaper, plan, args)
        finally:
            if wallpaper.current:
                wallpaper.prune()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        raise SystemExit(f"Daylight: {error}")
