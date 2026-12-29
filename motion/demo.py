#!/usr/bin/env python3
"""Open Kinetic in a disposable Herdr window and core."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from contextlib import suppress
from pathlib import Path

HERE = Path(__file__).resolve().parent


def environment(root):
    env = os.environ.copy()
    for key in ("HC_SOCKET", "HC_TERMINAL_ID", "HC_MACHINE", "HC_AGENT"):
        env.pop(key, None)
    for kind in ("CACHE", "CONFIG", "DATA", "STATE"):
        env[f"XDG_{kind}_HOME"] = str(root / kind.lower())
    (root / "run").mkdir(mode=0o700)
    env.update(HERDR_APP_HOME=str(root / "app"), HERDR_APP_NO_UPDATE="1",
               HERDR_TELEMETRY="0", HC_SESSION=root.name, XDG_RUNTIME_DIR=str(root / "run"))
    return env


def prepare(home, version):
    def write(name, data):
        (home / name).write_text(json.dumps(data))

    (home / "layouts").mkdir(parents=True)
    shutil.copytree(HERE / "mods", home / "mods")
    write("layouts/kinetic.json", {
        "type": "block", "id": "kinetic", "title": "Kinetic", "theme": "graphite",
        "titlebar": "none", "traffic_lights": [16, 32], "window_drag": True,
        "content": {"mod": "kinetic"},
    })
    write("settings.json", {"zoom": 1})
    write("shared.json", {"frame.welcomed": "skipped", "layout": "kinetic"})
    write("window.json", {"state": "windowed", "bounds": [90, 60, 1100, 720]})
    write("update-notes.json", {"last_run": version, "presented": []})
    keys = {"escape": "app.quit", "cmd-q": "app.quit", "cmd-w": "app.quit",
            "space": "kinetic.play", "i": "kinetic.inspector", "s": "kinetic.shuffle",
            "m": "kinetic.motion", "f": "kinetic.fps", "r": "kinetic.reset"}
    keys.update({str(i): f"kinetic.scene{i}" for i in range(1, 5)})
    write("keys.json", {"global": keys})


def launch(root):
    env = environment(root)
    home = root / "app"

    def command(*args):
        proc = subprocess.run(args, env=env, text=True, capture_output=True, timeout=15)
        if proc.returncode:
            raise RuntimeError(proc.stderr.strip() or proc.stdout.strip() or f"{args[0]} failed")
        return proc.stdout

    version = command("herdr-app", "--version").split()[-1]
    prepare(home, version)
    print(command("herdr-app", "check", str(home / "mods" / "kinetic")).strip(), flush=True)
    core = json.loads(command("hc", "server", "start", "--json"))
    app = None
    try:
        app = subprocess.Popen(["herdr-app"], env=env)
        deadline = time.monotonic() + 12
        while app.poll() is None and time.monotonic() < deadline:
            time.sleep(.2)
            try:
                state = json.loads(command("herdr-app", "status"))
            except (RuntimeError, json.JSONDecodeError):
                continue
            if state["errors"]:
                raise RuntimeError(str(state["errors"]))
            if state["layout"] == "kinetic":
                break
        else:
            raise RuntimeError("Kinetic did not open")
        print(f"Kinetic · Herdr {version} · {home}", flush=True)
        print("1–4 scenes   Space action   S shuffle   M motion   I inspector   F FPS   R reset   Esc quit", flush=True)
        app.wait()
    finally:
        if app and app.poll() is None:
            with suppress(RuntimeError, subprocess.TimeoutExpired):
                command("herdr-app", "do", "app.quit")
                app.wait(timeout=5)
            if app.poll() is None:
                app.terminate()
                app.wait(timeout=5)
        state = json.loads(command("hc", "server", "status", "--json"))
        if state["core"]["id"] == core["core"]["id"] and state["pid"] == core["pid"]:
            command("hc", "server", "stop", "--json")


if __name__ == "__main__":
    try:
        with tempfile.TemporaryDirectory(prefix="kinetic-", dir="/tmp") as folder:
            launch(Path(folder))
    except KeyboardInterrupt:
        pass
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        sys.exit(f"Kinetic stopped. {error}")
