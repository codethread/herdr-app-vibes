#!/usr/bin/env python3
"""Run the lake scenes in a disposable Herdr home and core."""

import argparse
import csv
import ctypes
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager, suppress
from pathlib import Path

HERE = Path(__file__).resolve().parent
RATES = (1, 2, 4, 8)
STILLS = ("static", "still")
NAMES = {
    "under": "Sheet behind tab",
    "sheet": "Sheet in panel",
    "gif": "GIF in panel",
    "alpha": "Transparent PNGs",
    "bg": "Whole images",
    "static": "Still background",
    "still": "Still panel",
}


def scene(mode, rate, preview):
    def background(name):
        return {"image": f"art/{name}.png", "fit": "cover"}

    def terminal(i=0):
        return {"type": "block", "id": f"pic{i}", "content": {"tab": "active"}}

    def mod(name, height, **props):
        return {"type": "block", "id": name, "size": {"px": height},
                "content": {"mod": "ripple", "props": props}}

    if mode in STILLS:
        rate = 0
    if mode in ("alpha", "bg"):
        frames = []
        prefix = "a" if mode == "alpha" else "w"
        for i in range(8 * rate):
            frame = terminal(i)
            frame["background"] = background(prefix + str(i * 8 // rate))
            frames.append(frame)
        children = [{"id": "scenes", "type": "stack", "active": "pic0", "children": frames},
                    mod("clock", 1, mode=mode, hz=rate)]
    elif mode == "static":
        children = [terminal()]
    else:
        top = ({"type": "block", "id": "host", "content": {"mod": "under"}}
               if mode == "under" else terminal())
        children = [top, mod("lake", 222, mode="sheet" if mode == "under" else mode, hz=rate)]
    if preview:
        if mode in ("alpha", "bg"):
            # Keep the base and the changing PNGs in the same coordinate space.
            children[0]["background"] = background("w0")
        bar = mod("bar", 48, mode="bar", label=NAMES[mode], hz=rate)
        bar["window_drag"] = True
        children.insert(0, bar)
    return {
        "type": "column", "id": "root", "title": NAMES[mode], "titlebar": "none",
        "traffic_lights": [16, 24], "font_size": 14, "terminal_padding": [34, 24],
        "background": background("w0"), "terminal_opacity": 0, "resizable": False,
        "colors": dict.fromkeys(("background", "canvas", "chrome"), "#00000000"),
        "children": children,
    }


def name(mode, rate):
    return f"wave-{mode}-{rate}"


def keymap(mode, rate):
    def step(values, current, by):
        return values[(values.index(current) + by) % len(values)]

    def switch(m, r):
        return {"command": "layout.switch", "args": {"name": name(m, r)}}

    modes = list(NAMES)
    keys = {
        "up": switch(step(modes, mode, -1), rate),
        "down": switch(step(modes, mode, 1), rate),
    }
    if mode not in STILLS:
        keys["left"] = switch(mode, step(RATES, rate, -1))
        keys["right"] = switch(mode, step(RATES, rate, 1))
    return keys


def prepare(root, args):
    home = root / "app"
    (home / "layouts").mkdir(parents=True)
    for folder in ("art", "mods"):
        shutil.copytree(HERE / folder, home / folder)

    def write(file, data):
        (home / file).write_text(json.dumps(data))

    keys = {"global": {"escape": "app.quit", "cmd-q": "app.quit", "ctrl-shift-q": "app.quit"}}
    for mode in NAMES:
        for rate in ((0,) if args.bench and mode in STILLS else RATES):
            key = name(mode, rate)
            write(f"layouts/{key}.json", scene(mode, rate, not args.bench))
            if not args.bench:
                keys["layout:" + key] = keymap(mode, rate)
    write("keys.json", keys)
    write("settings.json", {"zoom": 1})
    write("window.json", {"state": "windowed", "bounds": [32, 54, 814, 623]})
    first = name("static", 0) if args.bench else name(args.mode, args.fps)
    write("shared.json", {"frame.welcomed": "skipped", "layout": first})
    return home, first


def environment(root, home):
    env = os.environ.copy()
    for k in ("HC_SOCKET", "HC_TERMINAL_ID", "HC_MACHINE", "HC_AGENT"):
        env.pop(k, None)
    for kind in ("CACHE", "CONFIG", "DATA", "STATE"):
        env[f"XDG_{kind}_HOME"] = str(root / kind.lower())
    if env.get("WAYLAND_DISPLAY") and env.get("XDG_RUNTIME_DIR"):
        env["WAYLAND_DISPLAY"] = os.path.join(env["XDG_RUNTIME_DIR"], env["WAYLAND_DISPLAY"])
    (root / "run").mkdir(mode=0o700)
    env.update(HERDR_APP_HOME=str(home), HERDR_APP_NO_UPDATE="1", HERDR_TELEMETRY="0",
               HC_SESSION="wave" + root.name.split("-")[-1], XDG_RUNTIME_DIR=str(root / "run"))
    return env


def command(env, *argv):
    proc = subprocess.run(argv, env=env, text=True, capture_output=True, timeout=12)
    if proc.returncode:
        raise RuntimeError(proc.stderr.strip() or proc.stdout.strip() or f"{argv[0]} failed")
    return proc.stdout


def wait_ready(env, app, target):
    deadline = time.monotonic() + 12
    requested_frame = False
    while app.poll() is None and time.monotonic() < deadline:
        try:
            state = json.loads(command(env, "herdr-app", "status"))
        except (RuntimeError, json.JSONDecodeError):
            time.sleep(.15)
            continue
        if state["errors"]:
            raise RuntimeError(str(state["errors"]))
        if state["layout"] == target and state.get("tab") == "lake":
            if target.startswith("wave-under-") == bool(state["overlays"]):
                return
            # A covered window may defer the size event that opens the underlay.
            # Request one frame during setup, outside the timed benchmark.
            if not requested_frame:
                with suppress(RuntimeError):  # The first frame may still be unavailable.
                    command(env, "herdr-app", "shot", str(Path(env["HERDR_APP_HOME"]) / "ready.png"))
                    requested_frame = True
        time.sleep(.15)
    raise RuntimeError(f"Demo did not reach {target}. Check that Herdr and hc are up to date.")


@contextmanager
def session(root, args):
    home, first = prepare(root, args)
    env = environment(root, home)
    version = command(env, "herdr-app", "--version").strip().split()[-1]
    print(f"Herdr {version}", flush=True)
    # Suppress first-run release notes only in the disposable window.
    (home / "update-notes.json").write_text(json.dumps({"last_run": version, "presented": []}))
    for mod in ("ripple", "under"):
        command(env, "herdr-app", "check", str(home / "mods" / mod))
    core = json.loads(command(env, "hc", "server", "start", "--json"))
    app = None
    try:
        command(env, "hc", "run", "--bg", "--no-parent", "--cwd", str(root),
                "--label", "herdr.space=waves", "--label", "herdr.tab=lake", "--",
                sys.executable, str(HERE / "idle.py"), "bench" if args.bench else "preview")
        app = subprocess.Popen(["herdr-app"], env=env)
        wait_ready(env, app, first)
        yield env, app
    finally:
        if app and app.poll() is None:
            with suppress(RuntimeError, subprocess.TimeoutExpired):
                command(env, "herdr-app", "do", "app.quit")
                app.wait(timeout=5)
            if app.poll() is None:
                app.terminate()
                app.wait(timeout=5)
        (root / "end").touch()
        for _ in range(20):
            state = json.loads(command(env, "hc", "server", "status", "--json"))
            if state["core"]["id"] != core["core"]["id"] or state["pid"] != core["pid"]:
                break
            if not state["live"]:
                command(env, "hc", "server", "stop", "--json")
                break
            time.sleep(.1)


def cpu_seconds(pid):
    if sys.platform.startswith("linux"):
        fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
        return (int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK")
    # macOS rusage_info_v0 has a 16-byte UUID followed by ten uint64_t
    # counters. User and system CPU are in Mach absolute time units.
    info = (ctypes.c_uint64 * 12)()
    scale = (ctypes.c_uint32 * 2)()
    lib = ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
    if lib.proc_pid_rusage(pid, 0, ctypes.byref(info)) or lib.mach_timebase_info(scale):
        raise RuntimeError("Could not sample the demo process")
    return (info[2] + info[3]) * scale[0] / scale[1] / 1e9


def benchmark(env, app, args, output):
    rates = RATES if args.all_rates else (args.fps,)
    pairs = [("static", 0), ("still", 0)] + [
        (m, r) for r in rates for m in NAMES if m not in STILLS]
    writer = csv.writer(output) if output else None
    if writer:
        writer.writerow(["mode", "fps", "seconds", "cpu_percent_one_core", "width", "height"])
    print("Keep the window visible. CPU is a percentage of one core.", flush=True)
    for mode, rate in pairs:
        target = name(mode, rate)
        command(env, "herdr-app", "do", "layout.switch", "--name", target)
        wait_ready(env, app, target)
        time.sleep(1.1)
        bounds = json.loads((Path(env["HERDR_APP_HOME"]) / "window.json").read_text())["bounds"]
        print(f"{NAMES[mode]:22} {rate} fps  {bounds[2]:g} × {bounds[3]:g}  ", end="", flush=True)
        start = time.monotonic()
        before = cpu_seconds(app.pid)
        try:
            app.wait(timeout=args.seconds)
        except subprocess.TimeoutExpired:
            pass
        else:
            print("stopped")
            return
        cpu = cpu_seconds(app.pid) - before
        elapsed = time.monotonic() - start
        percent = 100 * cpu / elapsed
        wait_ready(env, app, target)
        print(f"{percent:.2f}%", flush=True)
        if writer:
            writer.writerow([mode, rate, round(elapsed, 3), round(percent, 3), *bounds[2:]])
            output.flush()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=NAMES, default="under", help="initial preview")
    parser.add_argument("--fps", type=int, choices=RATES, default=2)
    parser.add_argument("--bench", action="store_true", help="measure each method and exit")
    parser.add_argument("--all-rates", action="store_true", help="benchmark all four rates")
    parser.add_argument("--seconds", type=int, default=8, help="seconds per sample (default 8)")
    parser.add_argument("--csv", type=Path, help="save benchmark results to a new CSV")
    args = parser.parse_args()
    if args.seconds < 1 or ((args.all_rates or args.csv) and not args.bench):
        parser.error("Use positive seconds. --all-rates and --csv require --bench.")
    if sys.platform not in ("darwin", "linux"):
        parser.error("Use macOS or Linux.")
    for prog in ("herdr-app", "hc"):
        if not shutil.which(prog):
            parser.error(f"{prog} is missing. Install Herdr and enable its command-line tools.")
    print(platform.system(), platform.machine(), flush=True)
    with tempfile.TemporaryDirectory(prefix="waves-", dir="/tmp") as folder:
        with session(Path(folder), args) as (env, app):
            if args.bench:
                if args.csv:
                    with args.csv.open("x", newline="") as output:
                        benchmark(env, app, args, output)
                else:
                    benchmark(env, app, args, None)
            else:
                print("↑ ↓ scene    ← → speed    Esc quit", flush=True)
                app.wait()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (RuntimeError, OSError, subprocess.SubprocessError) as error:
        sys.exit(f"Wave demo stopped. {error}")
