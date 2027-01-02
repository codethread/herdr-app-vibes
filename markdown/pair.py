"""Experiment with a temporary pair inside one tab. Only touch our disposable core."""
import json
import os
from pathlib import Path
import subprocess
import sys


def document(method, env, core, **fields):
    requests = [("hello", {}), (method, dict(name="herdr-app", **fields))]
    # Verify the endpoint on this same connection before issuing a write.
    with subprocess.Popen(["hc", "connect", "--session", env["HC_SESSION"]], env=env,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as process:
        try:
            for index, (name, params) in enumerate(requests):
                process.stdin.write(json.dumps(dict(id=index, jsonrpc="2.0", method=name, params=params)) + "\n")
                process.stdin.flush()
                reply = json.loads(process.stdout.readline())
                if "error" in reply:
                    raise RuntimeError(reply["error"]["message"])
                result = reply["result"]
                if index == 0 and result["core"]["id"] != core:
                    raise RuntimeError("Wrong Herdr Core")
            return result
        finally:
            process.stdin.close()


def flip(node, terminal, show):
    """Wrap only this editor on entry. Unwrap using the divider's latest size."""
    key = "pair-" + terminal
    if node["id"] == key:
        if show or [child["id"] for child in node["children"]] != ["p-" + terminal, "read-" + terminal]:
            raise ValueError("The pair changed. Try again.")
        source = node["children"][0]
        if "size" in node:
            source["size"] = node["size"]
        node.clear()
        node.update(source)
        return True
    if node["id"] == "p-" + terminal and node.get("content", {}).get("terminal") == terminal:
        if not show:
            raise ValueError("The editor is already visible")
        size = node.pop("size", None)
        view = dict(id="read-" + terminal, type="block", content=dict(
            mod="reader", props=dict(terminal=terminal, native=True)))
        source = node.copy()
        node.clear()
        node.update(id=key, type="stack", active=view["id"], children=[source, view])
        if size:
            node["size"] = size
        return True
    return any(flip(child, terminal, show) for child in node.get("children", []))


def change(env, core, terminal, show):
    snapshot = document("doc.get", env, core)
    value = snapshot["value"]
    tab = value["spaces"][0]["tabs"][0]
    if tab["id"] != "folio-demo" or not flip(tab["root"], terminal, show):
        raise ValueError("Missing demo editor")
    # A competing resize wins. Never resubmit a stale copy of the tree.
    return document("doc.set", env, core, version=snapshot["version"], value=value)


if __name__ == "__main__":
    home = Path(os.environ["HERDR_APP_HOME"])
    session = json.loads((home.parent / "demo.json").read_text())
    terminal, action = sys.argv[1:]
    if (home.name != "app" or home.parent.name != os.environ["HC_SESSION"]
            or not home.parent.name.startswith("folio-") or terminal not in session["editors"]
            or action not in ("show", "hide")):
        raise SystemExit("Outside the Markdown demo")
    change(os.environ, session["core"], terminal, action == "show")
