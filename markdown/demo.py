"""Run the three views with the same terminals, without touching the daily app or core."""
import argparse
import contextlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

from pair import change, document

HERE = Path(__file__).resolve().parent
LINE = dict(width=2, color="#363b45", hover="#74d7be", active="#74d7be")
SHELL = """
$env.config.show_banner = false
$env.PROMPT_COMMAND = {|| ' ❯ ' }
$env.PROMPT_COMMAND_RIGHT = {|| '' }
$env.PROMPT_INDICATOR = ''
print $"(ansi cyan_bold)  VIBES   /   MARKDOWN(ansi reset)"
print ''
print '  This is a live Nushell terminal.'
print '  Drag its divider to resize the page.'
print ''
print '  ⌘1   One editor'
print '  ⌘2   Two independent editors'
print '  ⌘3   Native panes  ·  ⌘⇧S to swap'
print ''
print '  In Neovim, make an unsaved edit.'
print '  Press Esc, then ⌘⇧V to read it.'
print '  Press ⌘⇧V again to resume.'
print ''
print '  Demo files are temporary.'
print ''
"""


def write(path, data):
    path.write_text(json.dumps(data))


def block(name, **content):
    return dict(type="block", id=name, content=content)


def group(name, kind, children, **options):
    return dict(type=kind, id=name, children=children, **options)


def layout(config):
    def editor(t):
        return group("slot-" + t, "stack", [
            block("edit-" + t, terminal=t),
            block("page-" + t, mod="reader", props=dict(terminal=t)),
        ], active="edit-" + t, min=140)

    a, b = config["editors"]
    rail = group("editors", "column", [editor(a), dict(editor(b), hidden=True)], divider=LINE)
    desk = group("desk", "row", [
        dict(block("shell", terminal=config["shell"]), size=dict(weight=0.38), min=180),
        dict(rail, size=dict(weight=0.62), min=250)
    ], divider=LINE)
    native = dict(block("native", tab="active", pane=dict(gap=2, background="background")), movable=False)
    return group("root", "column", [
        dict(block("bar", mod="folio", props=config), size=dict(px=52)),
        group("scene", "stack", [desk, native], active="desk", background="#363b45")
    ], title="Markdown lab", theme="graphite", resizable=False, font_size=14,
        ui_font="Geist", terminal_padding=[10, 10], colors=dict(background="#191c22"))


def initial(root, config):
    def pane(t):
        return block("p-" + t, terminal=t)
    column = group("pair-column", "column", [pane(t) for t in config["editors"]], size=dict(weight=0.62))
    tree = group("folio-demo", "row", [
        dict(pane(config["shell"]), size=dict(weight=0.38)), column])
    return dict(spaces=[dict(id="lab", folder=str(root), tabs=[dict(id="folio-demo", root=tree)])])


def sandbox(root):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("HC_", "HERDR_"))}
    for kind in ("CACHE", "CONFIG", "DATA", "STATE"):
        env[f"XDG_{kind}_HOME"] = str(root / kind.lower())
    (root / "run").mkdir(mode=0o700)
    (root / "config/nushell").mkdir(parents=True)
    (root / "config/nushell/config.nu").touch()
    env.update(HC_SESSION=root.name, HERDR_APP_HOME=str(root / "app"), HERDR_APP_NO_UPDATE="1",
               HERDR_TELEMETRY="0", XDG_RUNTIME_DIR=str(root / "run"))
    return env


@contextlib.contextmanager
def session(root, same_file=False):
    env = sandbox(root)
    home = root / "app"
    (home / "layouts").mkdir(parents=True)
    shutil.copytree(HERE / "mods", home / "mods")
    for filename in ("field-notes.md", "postcard.md"):
        shutil.copy(HERE / filename, root)

    def cmd(*args):
        return subprocess.check_output(args, cwd=root, env=env, text=True, timeout=8)

    def start(*args):
        return json.loads(cmd("hc", "run", "--bg", "--no-parent", "--no-notify", "--json",
                              "--label", "herdr.space=lab", "--label", "herdr.tab=folio-demo",
                              "--", *args))["address"]

    core = json.loads(cmd("hc", "server", "start", "--json"))
    identity = core["core"]["id"]
    if core["live"] or document("doc.get", env, identity)["version"] != 0:
        raise RuntimeError("The test core isn't empty")
    try:
        if not shutil.which("nvim") or not shutil.which("nu"):
            raise RuntimeError("The demo needs Neovim and Nushell on PATH")
        config = dict(shell=start("nu", "-n", "--no-history", "-e", SHELL),
                      editors={}, core=identity, python=sys.executable, helper=str(HERE / "pair.py"),
                      nvim=shutil.which("nvim"))
        names = ["field-notes.md", "field-notes.md" if same_file else "postcard.md"]
        for index, filename in enumerate(names):
            address = str(root / f"editor-{index}.sock")
            terminal = start(config["nvim"], "--listen", address, "-n", "-i", "NONE",
                             "-u", str(HERE / "editor.lua"), filename)
            config["editors"][terminal] = address
        write(root / "demo.json", config)
        document("doc.set", env, identity, version=0, value=initial(root, config))
        write(home / "layouts/folio.json", layout(config))
        write(home / "shared.json", {"layout": "folio", "frame.welcomed": "skipped"})
        write(home / "settings.json", {"zoom": 1.0, "sounds": {"enabled": False}})
        write(home / "window.json", {"state": "windowed", "bounds": [90, 80, 1210, 780]})
        write(home / "keys.json", {"global": {
            "cmd-1": "folio.one", "cmd-2": "folio.two", "cmd-3": "folio.three",
            "cmd-shift-v": "folio.toggle", "cmd-shift-s": "folio.swap", "cmd-w": "app.quit", "cmd-q": "app.quit",
            "cmd-h": "app.hide", "cmd-m": "window.minimize", "cmd-=": "app.zoom_in",
            "cmd--": "app.zoom_out", "cmd-0": "app.zoom_reset"},
            "terminal": {"cmd-v": "terminal.paste", "cmd-c": "terminal.copy"}})
        version = cmd("herdr-app", "--version").split()[-1]
        write(home / "update-notes.json", dict(last_run=version, presented=[]))
        for name in ("folio", "reader"):
            cmd("herdr-app", "check", str(home / "mods" / name))
        for endpoint in config["editors"].values():
            deadline = time.monotonic() + 4
            while not Path(endpoint).is_socket():
                if time.monotonic() > deadline:
                    raise RuntimeError("Neovim did not start")
                time.sleep(0.04)
        yield env, config, cmd
    finally:
        now = json.loads(cmd("hc", "server", "status", "--json"))
        if now["pid"] == core["pid"] and now["core"]["id"] == identity:
            cmd("hc", "server", "stop", "--json")


def verify(config, env, cmd):
    ids = list(config["editors"])
    assert "live Nushell" in cmd("hc", "read", config["shell"])
    buffers = []
    for index, (t, address) in enumerate(config["editors"].items()):
        def evaluate(expr):
            return cmd(config["nvim"], "--server", address, "--remote-expr", expr)
        evaluate("setline(1, '# Draft " + str(index) + "')")
        page = json.loads(evaluate("v:lua.folio()"))
        assert page["terminal"] == t and page["changed"]
        buffers.append(page)
    assert buffers[0]["name"] == buffers[1]["name"] and buffers[0]["text"] != buffers[1]["text"]
    assert len(set(ids)) == 2
    print("Separate unsaved buffers", [(p["terminal"], p["name"], p["text"].splitlines()[0]) for p in buffers])
    def read():
        return document("doc.get", env, config["core"])
    def row(doc):
        return doc["value"]["spaces"][0]["tabs"][0]["root"]["children"]
    before = read()
    for t in ids:
        cmd(config["python"], config["helper"], t, "show")
    current = read()
    left, right = row(current)
    assert left == row(before)[0]
    assert [child["active"] for child in right["children"]] == ["read-" + t for t in ids]
    left["size"] = {"weight": 0.45}
    right["size"] = {"weight": 0.55}
    right["children"][0]["size"] = {"weight": 0.57}
    right["children"][1]["size"] = {"weight": 0.43}
    document("doc.set", env, config["core"], version=current["version"], value=current["value"])
    # Verify that replaying the pre-resize version cannot undo a resize.
    try:
        document("doc.set", env, config["core"], version=current["version"], value=before["value"])
    except RuntimeError:
        pass
    else:
        raise AssertionError("Core accepted a stale tree")
    for t in reversed(ids):
        change(env, config["core"], t, False)
    after = read()
    assert [s["size"]["weight"] for s in row(after)[1]["children"]] == [0.57, 0.43]
    for s in row(after)[1]["children"]:
        del s["size"]
    row(before)[0]["size"] = {"weight": 0.45}
    row(before)[1]["size"] = {"weight": 0.55}
    assert after["value"] == before["value"]
    print("Native pairs restored both source panes with updated weights and an unchanged left terminal")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="test with two live Neovim buffers without a window")
    parser.add_argument("--same-file", action="store_true", help="open the same sample file in both editors")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="folio-", dir="/tmp") as tmp:
        root = Path(tmp)
        with session(root, args.same_file or args.check) as (env, config, cmd):
            if args.check:
                return verify(config, env, cmd)
            print(f"Markdown lab · {tmp} · ⌘1/2/3 compare · ⌘⇧V toggle · ⌘Q quit", flush=True)
            subprocess.run(["herdr-app"], env=env, cwd=root, check=True)


if __name__ == "__main__":
    main()
