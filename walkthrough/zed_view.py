"""Open a captured walkthrough and its current source locations in Zed."""

import re
import subprocess
from itertools import islice
from pathlib import Path
from tempfile import NamedTemporaryFile
from textwrap import fill
from urllib.parse import quote


def _text(value):
    # Treat agent prose and filenames as text, including Markdown image syntax.
    return re.sub(r"([\\\[\]<>*~|])", r"\\\1", " ".join(value.splitlines()))


def _source(root, step):
    """Only offer a jump if the exact cited lines still exist in this checkout."""
    try:
        path = (root / step["path"]).resolve(strict=True)
        if not path.is_relative_to(root) or not path.is_file():
            return None
        with path.open(encoding="utf-8") as source:
            lines = list(islice(source, step["start"] - 1, step["end"]))
    except (OSError, RuntimeError, UnicodeError):
        return None
    if len(lines) != step["end"] - step["start"] + 1:
        return None
    return path if "".join(lines).removesuffix("\n") == step["code"] else None


def open_zed(walk, directory):
    root = Path(walk["root"]).resolve()
    steps = walk["steps"]
    count = "1 step" if len(steps) == 1 else f"{len(steps)} steps"
    parts = [f"# {_text(walk['title'])}"]
    tabs, links = {}, []
    for index, step in enumerate(steps, 1):
        start, end = step["start"], step["end"]
        label = f"{_text(step['path'])}:{start}" + (f"–{end}" if end != start else "")
        path = _source(root, step)
        if path:
            # One tab per file. Each visit gets its own Markdown destination.
            tabs.setdefault(path, f"{path}:{start}:1")
            links.append(f"[{index}]: {quote(str(path))}#L{start}")
            heading = f"[{label}][{index}]"
        else:
            heading = f"{label} · Snapshot only (source changed or unavailable)"

        code = step["code"]
        fence = "`" * max([3] + [len(run) + 1 for run in re.findall(r"`+", code)])
        language = Path(step["path"]).suffix[1:].lower()
        if not language.isalnum() or language == "mermaid":
            language = ""
        why = fill(_text(step["why"]), 80, break_long_words=False, break_on_hyphens=False)
        parts.extend([f"## {index}. {heading}", why,
                      f"{fence}{language}\n{code}\n{fence}"])

    hint = "⌘⇧V to preview and follow source links" if links else "Captured snippets only"
    parts.insert(1, f"> {_text(root.name)} · {count} · {hint}")
    if links:
        parts.append("\n".join(links))
    guide = directory / "Walkthrough.md"
    with NamedTemporaryFile("w", encoding="utf-8", dir=directory, delete=False) as temp:
        temp.write("\n\n".join(parts) + "\n")
    Path(temp.name).replace(guide)
    project = [str(root)] if tabs else []
    subprocess.run(["zed", "--new", *project, *tabs.values(), str(guide)], check=True)
