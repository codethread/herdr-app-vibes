#!/usr/bin/python3 -I
"""Capture an ordered, annotated set of source ranges for three local viewers."""
import argparse
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
CACHE = Path.home() / "Library/Caches/herdr-walk"
VIEWERS = ("herdr", "nvim", "zed")
DEMO = (
    "How does Peek find the right terminal?",
    "app/mods/git-review/link.js:10-15",
    "A click gives us two separate facts. The folder tells Git where to look. The terminal tells Peek where to return.",
    "app/mods/git-review/activity.js:3-7",
    "originOf saves the terminal address and its creation time. Two agents can share a checkout and still have different origins.",
    "app/mods/git-review/activity.js:12-14",
    "When the review renders, this check finds the same live terminal. The creation time guards against a reused address.",
    "app/mods/git-review/activity.js:63-66",
    "There is one exception. A file mark takes priority, so another agent can become the target even if you followed the original link.",
    "app/mods/git-review/activity-view.js:20-23",
    "The button uses the address of the selected person. The tooltip shows you that address before you click.",
    "app/mods/git-review/main.js:188-190",
    "Herdr opens that terminal over the diff. The review stays in place while you read the conversation.",
)


def capture(root, title, pairs):
    if not title.strip() or len(title) > 180 or any(ord(c) < 32 for c in title):
        raise ValueError("give the walkthrough a title of 1–180 characters")
    if not 2 <= len(pairs) <= 40 or len(pairs) % 2:
        raise ValueError("supply 1–20 pairs of 'path:line-end' and 'reason'")
    files, steps = {}, []
    for spec, why in zip(pairs[::2], pairs[1::2]):
        match = re.fullmatch(r"(.+):(\d+)(?:-(\d+))?", spec)
        if not match or not why.strip():
            raise ValueError(f"expected path:line or path:start-end followed by a reason, got {spec!r}")
        path, first, last = match.groups()
        start, end = int(first), int(last or first)
        file = (root / path).resolve()
        if (Path(path).is_absolute() or ".." in Path(path).parts or not file.is_relative_to(root)
                or any(ord(c) < 32 for c in path) or not file.is_file()):
            raise ValueError(f"expected a file inside {root}, got {path!r}")
        if file not in files:
            if file.stat().st_size > 8 * 1024 * 1024:
                raise ValueError(f"{path} exceeds 8 MiB")
            text = file.read_text(encoding="utf-8")
            if "\0" in text:
                raise ValueError(f"{path} contains binary data")
            files[file] = text.removesuffix("\n").split("\n") if text else []
        lines = files[file]
        if not 1 <= start <= end <= len(lines):
            raise ValueError(f"{spec} is outside the file or reversed ({len(lines)} lines)")
        steps.append(dict(path=str(Path(path)), start=start, end=end, why=why,
                          code="\n".join(lines[start-1:end])))
    return dict(version=1, title=title, root=str(root), steps=steps)


def origin():
    terminal = os.environ.get("HC_TERMINAL_ID")
    if terminal:
        result = subprocess.run(["hc", "get", terminal, "--json"], capture_output=True)
        if result.returncode == 0:
            row = json.loads(result.stdout)
            source = dict(terminal=row["address"], created=row["created_ms"])
            tab = row.get("labels", {}).get("herdr.tab")
            if tab:
                source["tab"] = tab
            return source


def save(walk):
    data = json.dumps(walk, ensure_ascii=False).encode()
    if len(data) > 512 * 1024:
        raise ValueError("walkthrough exceeds 512 KiB, use shorter excerpts")
    key = secrets.token_hex(8)
    folder = CACHE / key
    CACHE.mkdir(mode=0o700, parents=True, exist_ok=True)
    folder.mkdir(mode=0o700)
    with (folder / "walk.tmp").open("xb") as out:
        os.fchmod(out.fileno(), 0o600)
        out.write(data)
    (folder / "walk.tmp").rename(folder / "walk.json")
    return key


def history():
    """Only metadata leaves the cache when the drawer refreshes."""
    CACHE.mkdir(mode=0o700, parents=True, exist_ok=True)
    rows = []
    for folder in CACHE.iterdir():
        if not re.fullmatch("[a-f0-9]{16}", folder.name) or folder.is_symlink():
            continue
        file = folder / "walk.json"
        try:
            info = file.stat()
            if file.is_symlink() or info.st_size > 512 * 1024:
                continue
            data = json.loads(file.read_bytes())
            if data["version"] != 1 or not data["steps"] or not isinstance(data["title"], str):
                continue
            rows.append(dict(key=folder.name, title=data["title"], steps=len(data["steps"]),
                             origin=data.get("origin"), time=info.st_mtime_ns // 1_000_000))
        except (OSError, ValueError, KeyError, TypeError):
            continue  # Missing, invalid or evicted while the drawer was refreshing.
    return sorted(rows, key=lambda r: r["time"], reverse=True)


def mount(args, pane, name):
    # An hc worker or external shell can have no pane. Never split a guessed target.
    terminal = os.environ.get("HC_TERMINAL_ID")
    if terminal and not pane:
        spaces = json.loads(subprocess.check_output(["herdr-app", "ls"]))["spaces"]
        pane = next((p["pane"] for s in spaces for t in s["tabs"] for p in t["terminals"]
                     if p["terminal"] == terminal), None)
    if pane:
        if args.get("mod") == "walkthrough":
            # Only a shown mod can receive commands. On a layout without the
            # drawer or an open viewer, the first split still uses pane.split.
            command = f'walkthrough.open:{pane}:{args["props"]["walk"]}'
            reply = subprocess.run(["herdr-app", "do", command], capture_output=True, text=True)
            if reply.returncode == 0:
                return
            if "unknown command" not in reply.stdout:
                raise RuntimeError(reply.stderr.strip() or reply.stdout.strip())
        action = "pane.split"
        args.update(pane=pane, direction="right")
    else:
        action = "tab.new"
        args.update(name=name)
    result = subprocess.run(["herdr-app", "do", action, json.dumps(args)], capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip())


def show(viewer, key, pane):
    if not re.fullmatch("[0-9a-f]{16}", key):
        raise ValueError("expected the 16-character ID printed by hwalk")
    file = CACHE / key / "walk.json"
    if not file.is_file():
        raise ValueError("walkthrough unavailable on this Mac, capture it again")
    if viewer == "herdr":
        mount(dict(mod="walkthrough", props=dict(walk=key)), pane, "Walkthrough")
    elif viewer == "nvim":
        nvim = shutil.which("nvim")
        if not nvim:
            raise ValueError("nvim is missing from PATH")
        argv = [nvim, "-u", "NONE", "-i", "NONE", "-n", "-R", "--cmd", "set nomodeline",
                "-S", str(HERE / "walk.lua"), "--", str(file)]
        mount(dict(argv=argv), pane, "Walkthrough · Neovim")
    else:
        sys.path.insert(0, str(HERE))
        from zed_view import open_zed
        open_zed(json.loads(file.read_bytes()), file.parent)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--skill", action="version", help="print the agent guide",
                        version=(HERE / "guide.md").read_text())
    commands = parser.add_subparsers(required=True, dest="mode")
    commands.add_parser("list", help="print local walkthrough metadata as JSON, newest first")
    new = commands.add_parser("new", help="capture ranges from the current checkout")
    new.add_argument("--open", choices=VIEWERS, dest="viewer")
    new.add_argument("title")
    new.add_argument("pairs", nargs="+", metavar="PATH:START-END WHY")
    demo = commands.add_parser("demo", help="follow Git Review from a click to Peek")
    demo.add_argument("viewer", nargs="?", choices=VIEWERS)
    for viewer in VIEWERS:
        sub = commands.add_parser(viewer, help=f"open an existing walkthrough in {viewer}")
        sub.add_argument("id")
        sub.add_argument("--pane", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.mode == "list":
        print(json.dumps(history(), ensure_ascii=False))
        return
    if args.mode in VIEWERS:
        show(args.mode, args.id, args.pane)
        return
    if args.mode == "demo":
        walk = capture(HERE.parent, DEMO[0], DEMO[1:])
    else:
        git = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True)
        root = Path(git.stdout.rstrip("\n")).resolve() if not git.returncode else Path.cwd()
        walk = capture(root, args.title, args.pairs)
    walk["origin"] = origin()
    key = save(walk)
    print(walk["title"])
    if args.mode == "demo":
        print("Cmd-click a link in Herdr to try the same walkthrough in each viewer.\n")
    for viewer in VIEWERS:
        print(f"{viewer:6}  https://walk.localhost/{key}/{viewer}")
    if args.viewer:
        show(args.viewer, key, None)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(f"hwalk: {error}")
