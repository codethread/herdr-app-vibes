"""Exercise previews, scrolling and agent access in an isolated Herdr window with a fake bridge."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
from contextlib import suppress

HERDR = Path(__file__).resolve().parents[1]
SOURCE = HERDR / "app/mods/gpt-live"

# Never load the real bridge. Test commands only exist in the disposable copy.
MOCK = """
import { focused, panes } from "herdr";
let lines = 1, extra = 0;
let playing, finish, started, pausedId, attached, stops = 0;
let focus = "t18", sentFocus, initialFocus, pending, old;
let activity = [];
let target;
const recent = [
  {id: "wait", kind: "tool", tool: "wait_for_agent", label: "Waiting for t18", target: "t18", status: "waiting", duration_ms: 3130},
  {id: "work", kind: "delegation", label: "Terra working", status: "running", duration_ms: 4870},
  {id: "screen", kind: "tool", tool: "read_agent", target: "t18", label: "Reading t18", status: "done", duration_ms: 143},
  {id: "other", kind: "tool", tool: "get_agent_status", target: "t7", label: "Checking t7", status: "failed", duration_ms: 61800},
  {id: "cancel", kind: "delegation", label: "Terra delegation", status: "cancelled", duration_ms: 5800},
  ...Array.from({length: 19}, (_, i) => ({id: "reply" + i, kind: "tool", tool: "message_agent",
    target: "t" + i, label: "Reply from t" + i, status: "done", duration_ms: 40 + i})),
];
const decisions = [];
const requests = [
  { id: "a", kind: "spawn_agent", target: "New Codex",
    text: "Check **this** <literally>. " + "Read this sentence. ".repeat(53) + "x".repeat(100) + "End of text." },
  { id: "b", kind: "spawn_agent", target: "New Codex", text: "Check the picker layout." },
  { id: "c", kind: "spawn_agent", target: "New Codex", text: "Review the new drawer tests." },
];
const legacy = {
  message: {id: "m", kind: "message_agent", target: "t18", text: "Check the layout."},
  interrupt: {id: "i", kind: "interrupt_agent", target: "t18", text: "Interrupt this agent’s current turn."},
};
export function chatter() {
  return {
    async ensure() {},
    async attach() { return attached ?? {status: "idle", transcript: []}; },
    async playPreview(id, voice) {
      if (playing) throw Error("overlapping samples");
      playing = id;
      await new Promise(resolve => { finish = resolve; });
    },
    async stopPreview(id) {
      if (id !== playing) throw Error("wrong sample");
      playing = null;
      stops++;
      finish();
    },
    async request(action, session_id, data) {
      if (action === "start") {
        if (playing) throw Error("sample still playing");
        started = data.voice;
        if (pausedId) {
          if (data.resume_from !== pausedId || session_id === pausedId) throw Error("invalid resume");
          pausedId = null;
        } else if (Object.keys(data).sort().join(",") !== "focused,voice") throw Error("unexpected start fields");
        initialFocus = data.focused;
        pending = null;
        activity = [];
      }
      if (action === "state") sentFocus = data?.focused;
      if (action === "approve") {
        if (pending?.kind !== "spawn_agent" || pending.id !== data.request_id)
          throw Error("unexpected approval request");
        decisions.push(data);
        if (data.approved && target) activity = [{id: "created", kind: "tool", tool: "spawn_agent",
          target, status: "done", label: "Launched Codex · " + target, duration_ms: 60}];
        pending = pending === requests[1] ? requests[2] : null;
      }
      if (action === "pause") pausedId = session_id;
      if (action === "stop") pending = pausedId = null;
      const transcript = [{role: "user", text: "First question"},
        {role: "assistant", text: Array.from({length: lines}, (_, i) =>
          "Sentence " + (i + 1) + " in the same continuous response.").join(" ")}];
      for (let i = 1; i <= extra; i++) transcript.push({role: i % 2 ? "user" : "assistant", text: "Turn " + i});
      const reply = {session_id, transcript, muted: false, input_level: .3, output_level: .5,
        activity: action === "stop" ? undefined : activity,
        cost_usd: action === "stop" ? undefined : 0.146, cost_estimated: true,
        pending_action: pending, tool_activity:
          pending === legacy.message ? "Sent message to t18" :
          pending === legacy.interrupt ? "Interrupted t18" :
          pending ? "Waiting for approval" : "Checked agent status",
        elapsed_ms: 32000, status: action === "stop" ? "ended" : pausedId ? "paused" : "live"};
      attached = action === "stop" ? null : reply;
      return reply;
    },
  };
}

export function probe(view, name, cx) {
  const scroll = view.scroll;
  view.voice.readFocus = () => focus;
  if (name.startsWith("test-target-")) target = name.slice("test-target-".length);
  if (name === "test-failed-spawn") activity = [{id: "failed", kind: "tool", tool: "spawn_agent",
    target, status: "failed", label: "Launch failed", duration_ms: 8}];
  if (name === "test-unfocus") focus = "";
  if (name === "test-work") activity = recent;
  if (name === "test-finished") activity = recent.map(item =>
    ["running", "waiting"].includes(item.status) ? {...item, status: "done", label:
      item.kind === "delegation" ? "Terra finished" : "Reply from t18"} : item);
  if (name === "test-history") return view.toggleHistory(cx);
  if (name === "test-older") view.historyScroll.scroll_to_item(23);
  if (name === "test-newest") view.historyScroll.scroll_to_item(0);
  if (name === "test-message") pending = legacy.message;
  if (name === "test-interrupt") pending = legacy.interrupt;
  if (name === "test-spawn") pending = requests[0];
  if (name === "test-payload-end") view.payload.scroll_to_item(1);
  if (name === "test-replace") {
    old = view.buttons[true];
    old.press({click_count: 1});
    pending = requests[1];
  }
  if (name === "test-stale") {
    view.buttons[true].click({}, cx);
    old.press({click_count: 1});
    old.click({}, cx);
    view.command("approve", cx);
  }
  if (name === "test-deny" || name === "test-approve") {
    const button = view.buttons[name === "test-approve"];
    button.press({click_count: 1});
    button.click({}, cx);
  }
  if (name.startsWith("test-pick-")) {
    const [, , action, voice] = name.split("-");
    return view.pick(action, voice, cx);
  }
  if (name === "test-minimize") return view.command("close", cx);
  if (name === "test-pause") return view.command("pause", cx);
  if (name === "test-resume") return view.command("resume", cx);
  if (name === "test-end") return view.command("end", cx);
  if (name === "test-start") return view.perform("start", cx);
  if (name === "test-grow") lines += 40;
  if (name === "test-more") extra += 12;
  if (name === "test-up") scroll.scroll_to_item(0);
  if (name === "test-down") scroll.scroll_to_item(view.voice.state.transcript.length);
  if (name.startsWith("test-read")) {
    const state = view.voice.state;
    localStorage.setItem("reading", JSON.stringify({
      name, session: view.voice.id, status: state.status, turns: state.transcript.length, length: state.transcript[1]?.text.length,
      selected: view.voice.picker.selected.id, playing: view.voice.picker.previewing,
      stored: localStorage.getItem("voice"), started, stops, choosing: Boolean(view.choosing),
      initialFocus, sentFocus, focus: view.voice.focused, review: view.voice.review?.id, decisions,
      activity: state.tool_activity, buttons: Boolean(view.buttons), cost: state.cost_usd, estimated: state.cost_estimated,
      terminal: focused()?.terminal, tab: focused()?.tab, panes: panes().map(p => [p.terminal, p.tab, p.pane]),
      navigations: view.navigations ?? [],
      work: state.activity?.length, latest: state.activity?.[0]?.label, expanded: Boolean(view.historyOpen),
      history: [view.historyScroll.offset().y, view.historyScroll.viewport_size().height,
                view.historyScroll.content_size().height],
      payload: view.payload && [view.payload.offset().y, view.payload.viewport_size().height,
                                view.payload.content_size().height],
      y: scroll.offset().y, viewport: scroll.viewport_size().height, content: scroll.content_size().height,
    }));
    cx.spawn(() => localStorage.flush());
    return;
  }
  if (name === "test-grow" || name === "test-more") view.perform("poll", cx);
  cx.notify();
}
"""


def prepare(root):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("HC_", "HERDR_"))}
    for key in ("CACHE", "CONFIG", "DATA", "STATE"):
        env[f"XDG_{key}_HOME"] = str(root / key.lower())
    (root / "run").mkdir(mode=0o700)
    home = root / "app"
    env.update(HC_SESSION=root.name, XDG_RUNTIME_DIR=str(root / "run"), HERDR_APP_HOME=str(home),
               HERDR_APP_NO_UPDATE="1", HERDR_TELEMETRY="0")
    mod = home / "mods/gpt-live"
    mod.mkdir(parents=True)
    for path in [SOURCE / "session.js", SOURCE / "voices.js", SOURCE / "mod.json", *SOURCE.glob("*.svg")]:
        shutil.copy(path, mod)
    (mod / "bridge.js").write_text(MOCK)
    code = (SOURCE / "main.js").read_text()
    hook = "  command(name, cx) {"
    assert hook in code
    # A window manager may cover this mock window during the exercise.
    # Keep its simulated call alive, still respecting layout.hide.
    code = code.replace("window()?.visible && drawerShown(layout())", "drawerShown(layout())")
    code = code.replace(hook, hook + '\n    if (name.startsWith("test-")) return probe(this, name, cx);')
    code = code.replace('this.voice.showSpawns({ terminals, panes, run, notify });', '''
      this.voice.showSpawns({ terminals, panes, notify, run: (command, args) => {
        (this.navigations ??= []).push([command, args]);
        run(command, args);
      }});''')
    # Capture the real button callbacks in this copy. Give the review a scroll
    # handle and an end marker so we can measure it independently of the transcript.
    code = code.replace('  render(cx) {', '  render(cx) { this.buttons = null;')
    code = code.replace('return button.cursor_pointer()', '''
    this.buttons ??= {};
    this.buttons[approved] = {press, click};
    return button.cursor_pointer()''')
    code = code.replace('this.scroll = ScrollHandle.new();', '''
    this.scroll = ScrollHandle.new();
    this.payload = ScrollHandle.new();
    this.historyScroll = ScrollHandle.new();''')
    code = code.replace('.id("activity-history")', '.id("activity-history").track_scroll(this.historyScroll)')
    code = code.replace('.id("payload-" + review.serial)', '''
      .id("payload-" + review.serial).track_scroll(this.payload)''')
    code = code.replace('.child(review.text)))', '.child(review.text))).child(div().flex_none().h(1))')
    (mod / "main.js").write_text('import { probe } from "./bridge.js";\n' + code)
    (home / "layouts").mkdir()
    drawer = json.loads((HERDR / "examples/drawer.json").read_text())
    drawer["hidden"] = False
    layout = {"id": "root", "type": "row", "children": [
        {"id": "body", "type": "block", "content": {"tab": "active"}},
        drawer]}
    for name, value in [
        ("layouts/scroll-test", layout),
        ("settings", {"zoom": 1.2}),
        ("shared", {"layout": "scroll-test", "frame.welcomed": "skipped"}),
        ("window", {"state": "windowed", "bounds": [70, 80, 900, 680]}),
        ("update-notes", {"last_run": subprocess.check_output(["herdr-app", "--version"], text=True).split()[-1],
                          "presented": []}),
    ]:
        (home / (name + ".json")).write_text(json.dumps(value))
    return env


def exercise(root, shots=None):
    env = prepare(root)

    def cmd(*args):
        return subprocess.check_output(args, env=env, text=True, timeout=12)

    def step(action):
        cmd("herdr-app", "do", "gpt-live.test-" + action)

    def measure(label, action=None):
        if action:
            step(action)
        # Force a layout even if macOS has stopped painting this covered window.
        # The next frame applies scroll requests made during the first layout.
        time.sleep(.55)
        for _ in range(2):
            cmd("herdr-app", "shot", str(root / "frame.png"))
            time.sleep(.1)
        step("read-" + label)
        store = root / "app/data/gpt-live/store.json"
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            if store.exists():
                record = json.loads(json.loads(store.read_text()).get("reading", "{}"))
                if record.get("name") == "test-read-" + label:
                    break
            time.sleep(.05)
        else:
            raise RuntimeError(cmd("herdr-app", "status"))
        record["gap"] = record["content"] - record["viewport"] - record["y"]
        print(label, record, flush=True)
        if shots:
            cmd("herdr-app", "shot", str(shots / (label + ".png")))
        return record

    core = json.loads(cmd("hc", "server", "start", "--json"))
    app = None
    try:
        app = subprocess.Popen(["herdr-app"], env=env)
        deadline = time.monotonic() + 12
        while not (root / "app/herdr-app.sock").is_socket():
            if time.monotonic() > deadline or app.poll() is not None:
                raise RuntimeError("Isolated Herdr did not start")
            time.sleep(.1)
        time.sleep(.6)
        info = json.loads(cmd("herdr-app", "status"))
        assert info["layout"] == "scroll-test" and not info["errors"], info
        idle = measure("idle")
        assert idle["status"] == "idle" and idle["selected"] == "halo"
        step("pick-open")
        sample = measure("voices", "pick-preview-vesper")
        assert sample["playing"] == "vesper" and sample["selected"] == "halo" and not sample.get("started")
        choice = measure("choice", "pick-choose-gleam")
        assert choice["stored"] == "gleam" and choice["stops"] == 1 and not choice.get("started")
        step("pick-preview-quartz")
        first = measure("first", "start")
        assert first["started"] == "gleam" and first["stops"] == 2 and not first["choosing"]
        assert first["initialFocus"] == first["sentFocus"] == first["focus"] == "t18"
        assert first["cost"] == 0.146 and first["estimated"]
        long = measure("long", "grow")
        longer = measure("longer", "grow")
        up = measure("up", "up")
        work = measure("work", "work")
        assert work["work"] == 24 and not work["expanded"] and work["latest"] == "Waiting for t18"
        expanded = measure("expanded", "history")
        assert expanded["expanded"] and expanded["history"][2] > expanded["history"][1] > 0
        older = measure("older", "older")
        # macOS tiling can resize the window between targeting the last row
        # and measuring it. Reissue the scroll once at the new viewport size.
        if older["history"][1] != expanded["history"][1]:
            older = measure("older-after-resize", "older")
        offset, viewport, content = older["history"]
        assert offset > 0 and abs(offset + viewport - content) <= 2, older["history"]
        assert all(abs(r["y"] - up["y"]) <= 2 for r in (work, expanded, older))
        paused = measure("paused", "grow")
        assert abs(paused["history"][0] - offset) <= 2
        assert measure("newest", "newest")["history"][0] <= 2
        down = measure("down", "down")
        resumed = measure("resumed", "grow")
        more = measure("more", "more")
        finished = measure("finished", "finished")
        assert finished["work"] == 24 and finished["latest"] == "Reply from t18"
        assert not measure("collapsed", "history")["expanded"]
        assert abs(measure("expanded-follow", "history")["gap"]) <= 2
        ended = measure("ended", "end")
        assert ended["status"] == "ended" and ended["selected"] == "gleam"
        assert ended["expanded"] and ended["work"] == 24 and ended["history"][1] > 0
        assert not measure("ended-collapsed", "history")["expanded"]
        assert measure("ended-reopened", "history")["expanded"]
        assert ended["cost"] == 0.146 and ended["estimated"] and ended["focus"] == ""
        cmd("herdr-app", "do", "layout.resize", "--id", "gpt-live", "--px", "280")
        step("pick-open")
        after = measure("after", "pick-preview-beacon")
        assert after["choosing"] and after["playing"] == "beacon"
        done = measure("done", "pick-done")
        assert not done["choosing"] and done["stops"] == 3 and done["turns"] == more["turns"]
        step("pick-preview-gleam")
        cmd("herdr-app", "do", "layout.hide", "--id", "gpt-live")
        time.sleep(.8)
        cmd("herdr-app", "do", "layout.show", "--id", "gpt-live")
        reopened = measure("reopened")
        assert reopened["status"] == "idle" and reopened["stops"] == 4
        assert reopened["selected"] == "gleam" and not reopened.get("playing")
        narrow = measure("focused", "start")
        assert narrow["initialFocus"] == narrow["sentFocus"] == narrow["focus"] == "t18"
        assert not narrow["expanded"] and narrow["work"] == 0
        assert "review" not in narrow and not narrow["buttons"]
        step("minimize")
        time.sleep(.9)
        cmd("herdr-app", "do", "layout.show", "--id", "gpt-live")
        attached = measure("reattached")
        assert attached["status"] == "live" and attached["session"] == narrow["session"]
        assert attached["turns"] == narrow["turns"] and attached["cost"] == narrow["cost"]
        unfocused = measure("unfocused", "unfocus")
        assert unfocused["sentFocus"] == unfocused["focus"] == ""
        rest = measure("break", "pause")
        assert rest["status"] == "paused" and rest["viewport"] > 0
        cmd("herdr-app", "do", "layout.hide", "--id", "gpt-live")
        time.sleep(.8)
        cmd("herdr-app", "do", "layout.show", "--id", "gpt-live")
        assert measure("still-paused")["status"] == "paused"
        back = measure("back", "resume")
        assert back["status"] == "live" and back["turns"] == rest["turns"] and back["started"] == "gleam"
        narrow_end = measure("ended-narrow", "end")
        assert narrow_end["status"] == "ended" and narrow_end["viewport"] > 0
        cmd("herdr-app", "do", "layout.resize", "--id", "gpt-live", "--px", "352")
        again = measure("again", "start")
        assert again["initialFocus"] == again["sentFocus"] == ""
        for kind, activity in (("message", "Sent message to t18"), ("interrupt", "Interrupted t18")):
            direct = measure(kind, kind)
            assert direct["status"] == "live" and direct["activity"] == activity
            assert "review" not in direct and not direct["buttons"] and not direct["decisions"]
        assert measure("busy", "work")["work"] == 24
        assert measure("busy-history", "history")["expanded"]
        spawn = measure("spawn", "spawn")
        assert spawn["review"] == "a" and spawn["buttons"] and not spawn["decisions"]
        assert spawn["expanded"] and spawn["history"][1] > 0 and spawn["viewport"] > 0
        assert spawn["payload"][2] > spawn["payload"][1] > 0 and abs(spawn["gap"]) <= 2
        bottom = measure("payload", "payload-end")
        assert bottom["payload"][0] > 0 and abs(bottom["y"] - spawn["y"]) <= 2
        offset, viewport, content = bottom["payload"]
        assert abs(offset + viewport - content) <= 2
        replace = measure("replace", "replace")
        stale = measure("stale", "stale")
        assert replace["review"] == stale["review"] == "b" and not stale["decisions"]
        denied = measure("denied", "deny")
        assert denied["review"] == "c" and denied["decisions"] == [{"request_id": "b", "approved": False}]
        approved = measure("approved", "approve")
        assert "review" not in approved and not approved["buttons"]
        assert approved["decisions"] == denied["decisions"] + [{"request_id": "c", "approved": True}]
        assert measure("ended-agents", "end")["status"] == "ended"
        # Use only sleep processes in the temporary core. A background one
        # models the unlabelled terminal returned by Chatter after approval.
        assert json.loads(cmd("hc", "server", "status", "--json"))["pid"] == core["pid"]
        cmd("herdr-app", "do", "space.new", "--name", "Test", "--argv", '["/bin/sleep", "90"]')
        initial = measure("original", "start")
        original = initial["panes"][0]
        assert initial["terminal"] == original[0] and len(initial["panes"]) == 1
        target = json.loads(cmd("hc", "run", "--bg", "--no-parent", "--no-notify", "--json", "--",
                                "/bin/sleep", "90"))["address"]
        step("target-" + target)
        failed = measure("failed-spawn", "failed-spawn")
        assert failed["panes"] == [original] and not failed["navigations"]
        assert measure("request-tab", "spawn")["buttons"]
        opened = measure("new-tab", "approve")
        assert opened["terminal"] == target and opened["tab"] != original[1] and opened["status"] == "live", opened
        assert len(opened["panes"]) == 2 and original in opened["panes"]
        assert opened["navigations"] == [["terminal.keep", {"terminal": target, "place": "tab"}]]
        cmd("herdr-app", "do", "pane.focus", "--pane", original[2])
        away = measure("no-refocus")
        assert away["terminal"] == original[0] and away["navigations"] == opened["navigations"]
        step("end")
        assert measure("restart", "start")["status"] == "live"
        assert measure("request-existing", "spawn")["buttons"]
        existing = measure("existing-tab", "approve")
        assert existing["terminal"] == target and existing["tab"] == opened["tab"]
        assert existing["panes"] == opened["panes"] and len(existing["navigations"]) == 2
        assert existing["navigations"][-1][0] == "pane.focus"
        assert measure("end-dummy", "end")["status"] == "ended"
        assert not json.loads(cmd("herdr-app", "status"))["errors"]
        assert first["status"] == "live" and first["gap"] <= 2
        assert long["turns"] == longer["turns"] == resumed["turns"] == 2
        assert long["content"] > long["viewport"]
        assert longer["content"] > long["content"] and longer["y"] > long["y"]
        assert paused["content"] > up["content"] and up["gap"] > 100
        assert abs(paused["y"] - up["y"]) <= 2
        assert resumed["y"] > down["y"] and more["turns"] > resumed["turns"]
        for r in (long, longer, down, resumed, more):
            assert abs(r["gap"]) <= 2, r
    finally:
        if app and app.poll() is None:
            with suppress(subprocess.SubprocessError):
                cmd("herdr-app", "do", "app.quit")
                app.wait(timeout=5)
            if app.poll() is None:
                app.terminate()
                app.wait(timeout=5)
        state = json.loads(cmd("hc", "server", "status", "--json"))
        if state["core"]["id"] == core["core"]["id"] and state["pid"] == core["pid"]:
            cmd("hc", "server", "stop", "--json")


if __name__ == "__main__":
    import sys
    with tempfile.TemporaryDirectory(prefix="gpt-scroll-", dir="/tmp") as folder:
        exercise(Path(folder), Path(sys.argv[1]) if len(sys.argv) == 2 else None)
