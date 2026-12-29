import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chatter } from "../app/mods/gpt-live/bridge.js";
import { activitySummary, costLabel, drawerShown, durationLabel, focusedAgent, recentActivity, VoiceSession } from "../app/mods/gpt-live/session.js";
import { accents, VoicePicker } from "../app/mods/gpt-live/voices.js";

const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url)));
const state = (status, muted = false) => ({ status, muted, transcript: [] });

function fixture(respond, readFocus) {
  const events = [];
  const session = new VoiceSession({
    async ensure() { events.push(["ensure"]); },
    async attach() { return state("idle"); },
    async request(action, id, data) {
      events.push([action, id, data]);
      return respond?.(action) ?? state(action === "stop" ? "stopping" : "live", data?.muted);
    },
  }, null, readFocus);
  return { session, events, actions: () => events.map(event => event[0]) };
}

test("the example shortcut and palette toggle the same initially hidden drawer", () => {
  const drawer = read("examples/drawer.json");
  const layout = { id: "work", type: "row", children: [drawer] };
  const entry = read("app/mods/gpt-live/mod.json").palette[0];
  assert.equal(read("examples/keys.json")["layout:mac-stats"]["cmd-shift-g"], "layout.toggle:" + drawer.id);
  assert.equal(entry.command, "layout.toggle");
  assert.equal(entry.args.id, drawer.id);
  assert.equal(drawer.hidden, true);
  assert.equal(drawerShown(layout), false);
  drawer.hidden = false;
  assert.equal(drawerShown(layout), true);
  assert.equal(drawerShown({ type: "stack", active: "other", children: [layout] }), false);
  layout.hidden = true;
  assert.equal(drawerShown(layout), false);
});

test("focus is the local agent receiving terminal input, never a shell or another block", () => {
  const agents = ["t18", "tb", "remote/t1"].map(address => ({ address }));
  assert.equal(focusedAgent({ terminal: "t18", agent: "tb" }, agents), "t18");
  assert.equal(focusedAgent({ terminal: "t18", shown: "tb" }, agents), "tb");
  assert.equal(focusedAgent({ terminal: "t18", shown: "t77" }, agents), "");
  assert.equal(focusedAgent({ terminal: "t77", agent: "tb" }, agents), "");
  assert.equal(focusedAgent({ terminal: "remote/t1" }, agents), "");
  assert.equal(focusedAgent(null, agents), "");
});

const message = { id: "req-1", kind: "message_agent", target: "t18", text: "Review **this** <as text>." };
const interrupt = { id: "req-2", kind: "interrupt_agent", target: "tb", text: "Interrupt this agent’s current turn." };
const spawn = { id: "req-1", kind: "spawn_agent", target: "New Codex", text: "Review **this** <as text>." };
const replacement = { ...spawn, id: "req-2", text: "Review another change." };
const another = { ...spawn, id: "req-3", text: "Read the docs." };
const reviewing = pending_action => ({ ...state("live"), pending_action, tool_activity: "Waiting for approval" });

const delegation = { id: "bg", kind: "delegation", label: "Terra working", status: "running", duration_ms: 1833 };
const tool = { id: "read", kind: "tool", tool: "read_agent", target: "t18", label: "Reading t18",
  status: "waiting", started_ms: 500, duration_ms: 68123 };

test("activity is newest first, bounded, deduplicated and limited to display metadata", () => {
  const rows = recentActivity([null, { ...tool, status: "unknown" }, { ...tool, output: "private", args: "private" },
    { ...tool, label: "Earlier" }, ...Array.from({length: 30}, (_, i) => ({ ...delegation, id: String(i) }))]);
  assert.equal(rows.length, 24);
  assert.deepEqual(rows[0], { id: "read", kind: "tool", tool: "read_agent", target: "t18",
    label: "Reading t18", status: "waiting", duration_ms: 68123 });
  assert.equal(rows[1].id, "0");
  assert.equal(rows.at(-1).id, "22");
  assert.deepEqual(recentActivity("invalid"), []);
  assert.deepEqual([null, 0, 753, 1833, 68123].map(durationLabel), ["", "0 ms", "753 ms", "1.8 s", "1m 8s"]);
});

test("the summary prioritizes ongoing work while history retains the most recent outcome first", () => {
  for (const status of ["done", "failed", "cancelled"]) {
    const done = { ...tool, id: "last", status };
    assert.deepEqual(activitySummary([done, delegation, tool], false), { item: delegation, activeCount: 2 });
    assert.deepEqual(activitySummary([done, delegation, tool], true), { item: done, activeCount: 0 });
    assert.deepEqual(activitySummary([done], false), { item: done, activeCount: 0 });
  }
});

test("activity updates in place, survives End and clears for a new call and hide", async () => {
  let activity = [tool, delegation];
  const {session: s} = fixture(action => ({ ...state(action === "stop" ? "ended" : "live"), activity }));
  await s.open();
  await s.start();
  assert.equal(s.state.activity.length, 2);
  activity = [{ ...tool, status: "done", label: "Reply from t18" }, delegation];
  await s.poll();
  assert.equal(s.state.activity[0].label, "Reply from t18");
  assert.equal(s.state.activity.length, 2);
  activity = undefined;
  await s.mute();
  assert.equal(s.state.activity[0].status, "done");
  activity = [];
  await s.end();
  assert.equal(s.state.activity.length, 2);
  await s.start();
  assert.deepEqual(s.state.activity, []);
  activity = [{ ...delegation, status: "cancelled" }];
  await s.end();
  assert.equal(s.state.activity[0].status, "cancelled");
  await s.hide();
  assert.ok(!s.state.activity?.length);
});

test("only a completed local spawn gets a tab once, including a late terminal or an existing pane", async () => {
  const spawn = { ...tool, id: "created", tool: "spawn_agent", status: "done" };
  let activity = [tool, { ...spawn, status: "failed" }, { ...spawn, id: "remote", target: "other/t18" },
    { ...spawn, id: "delegate", kind: "delegation" }];
  const { session: s } = fixture(() => ({ ...state("live"), activity }));
  const calls = [], notices = [], rows = [], panes = [];
  const host = { terminals: () => rows, panes: () => panes, run: (...args) => calls.push(args),
    notify: n => notices.push(n) };
  await s.open();
  await s.start();
  s.showSpawns(host, 0);
  assert.equal(s.spawns.size, 0);
  activity = [spawn];
  await s.poll();
  s.showSpawns(host, 100);
  assert.equal(calls.length, 0);
  rows.push({address: "t18", state: "live"});
  s.showSpawns(host, 700);
  panes.push({terminal: "t18", pane: "pane-18"});
  await s.poll();
  s.showSpawns(host, 1200);
  assert.deepEqual(calls, [["terminal.keep", {terminal: "t18", place: "tab"}]]);
  await s.hide();
  s.showSpawns(host, 1500);
  await s.open();
  await s.start();
  s.showSpawns(host, 1600);
  s.showSpawns(host, 1700);
  assert.deepEqual(calls[1], ["pane.focus", {pane: "pane-18"}]);
  assert.equal(calls.length, 2);
  assert.deepEqual(notices, []);
});

test("missing, closed and failed-to-open terminals warn once, with no late focus after expiry or End", async () => {
  const activity = ["t5", "t6", "t7"].map(target => ({ ...tool, id: target, target, tool: "spawn_agent", status: "done" }));
  const { session: s } = fixture(() => ({ ...state("live"), activity }));
  const notices = [], rows = [{address: "t5", state: "exited"}, {address: "t7", state: "live"}];
  let attempts = 0;
  const host = { terminals: () => rows, panes: () => [],
    run() { attempts++; throw Error("terminal vanished"); }, notify: n => notices.push(n.title) };
  await s.open();
  await s.start();
  for (const ms of [0, 500, 3000, 3800]) s.showSpawns(host, ms);
  rows.push({address: "t6", state: "live"});
  s.showSpawns(host, 4700);
  await s.end();
  s.showSpawns(host, 5000);
  assert.equal(attempts, 1);
  assert.equal(new Set(notices).size, 3);
  assert.equal(notices.length, 3);
});

test("every call sends only voice and current focus, and every heartbeat refreshes focus even when blank", async () => {
  let focus = "t18";
  const { session: s, events } = fixture(undefined, () => focus);
  await s.open();
  await s.start();
  assert.deepEqual(events.at(-1)[2], { voice: "halo", focused: "t18" });
  for (focus of ["tb", "", "t3"]) {
    await s.poll();
    assert.deepEqual(events.at(-1)[2], { focused: focus });
    assert.equal(s.focused, focus);
  }
  await s.end();
  assert.equal(s.focused, "");
  focus = null;
  await s.start();
  assert.deepEqual(events.at(-1)[2], { voice: "halo", focused: "" });
  await s.poll();
  assert.deepEqual(events.at(-1)[2], { focused: "" });
  await s.hide();
  assert.equal(s.focused, "");
});

test("optional cumulative cost is labeled, retained at End, and cleared on the next Talk", async () => {
  for (const value of [undefined, null, -1, "0.23", NaN, Infinity])
    assert.equal(costLabel({cost_usd: value}), "");
  assert.equal(costLabel({cost_usd: 0}), "$0.00");
  assert.equal(costLabel({cost_usd: 0.004, cost_estimated: true}), "Est. <$0.01");
  assert.equal(costLabel({cost_usd: 0.208, cost_estimated: false}), "$0.21");
  const { session: s } = fixture(action => action === "state"
    ? { ...state("live"), cost_usd: 0.23, cost_estimated: true } : null);
  await s.open();
  await s.start();
  assert.equal(costLabel(s.state), "");
  await s.poll();
  assert.equal(costLabel(s.state), "Est. $0.23");
  await s.end();
  assert.equal(costLabel(s.state), "Est. $0.23");
  await s.start();
  assert.equal(costLabel(s.state), "");
});

test("the drawer never presents or auto-approves a message or interrupt from an older bridge", async () => {
  let pending = message;
  const { session: s, actions } = fixture(() => reviewing(pending));
  await s.open();
  await s.start();
  assert.equal(s.review, null);
  pending = another;
  await s.poll();
  const old = s.review;
  assert.equal(old.kind, "spawn_agent");
  for (pending of [interrupt, message, { ...interrupt, target: "New Codex" }, { ...message, target: "New Codex" }]) {
    await s.poll();
    assert.equal(s.review, null);
    await s.decide(old, true);
    await s.decide(pending, false);
  }
  assert.deepEqual(actions(), ["ensure", "start", "state", "state", "state", "state", "state"]);
});

test("each new agent requires a decision bound to the exact live request and session", async () => {
  let reply = { ...reviewing(spawn), status: "connecting" };
  const { session: s, events, actions } = fixture(action => action === "stop" ? null : reply, () => "tb");
  await s.open();
  await s.start();
  assert.deepEqual(events.at(-1)[2], { voice: "halo", focused: "tb" });
  assert.equal(s.review, null);
  reply = reviewing(spawn);
  await s.poll();
  const old = s.review;
  assert.equal(old.text, spawn.text);
  assert.ok(Object.isFrozen(old));
  reply = reviewing({ ...spawn });
  await s.poll();
  assert.equal(s.review, old);
  reply = reviewing(replacement);
  await s.poll();
  await s.decide(old, true);
  await s.decide({ ...s.review }, true);
  await s.decide(s.review, "yes");
  assert.ok(!actions().includes("approve"));
  const current = s.review;
  reply = reviewing(another);
  await s.decide(current, false);
  await s.decide(current, true);
  assert.equal(s.review.kind, "spawn_agent");
  await s.decide(s.review, true);
  assert.equal(s.review, null); // Even a repeated reply does not revive a decision.
  reply = reviewing(spawn);
  await s.poll();
  assert.equal(s.review, null);
  assert.deepEqual(events.filter(([a]) => a === "approve"), [
    ["approve", s.id, { request_id: "req-2", approved: false }],
    ["approve", s.id, { request_id: "req-3", approved: true }],
  ]);
  await s.end();
  await s.start();
  assert.equal(s.review.id, old.id);
  await s.decide(old, true);
  assert.equal(actions().filter(a => a === "approve").length, 2);
});

test("replaced, withdrawn, invalid and oversized payloads cannot be approved", async () => {
  let next = { ...spawn, text: "x".repeat(1200) };
  const { session: s, actions } = fixture(() => reviewing(next));
  await s.open();
  await s.start();
  const old = s.review;
  assert.equal(old.text, next.text);
  for (next of [spawn, { ...spawn, kind: "unknown", id: "a" }, { ...spawn, id: "b", target: "t18" },
    { ...spawn, id: "c", text: "x".repeat(1201) }, { ...spawn, id: "" }]) {
    await s.poll();
    assert.equal(s.review, null);
  }
  await s.decide(old, true);
  next = replacement;
  await s.poll();
  const withdrawn = s.review;
  next = null;
  await s.poll();
  next = replacement;
  await s.poll();
  await s.decide(withdrawn, true);
  assert.equal(s.review, null);
  assert.ok(!actions().includes("approve"));
});

test("late polls, duplicate clicks and late decisions cannot revive a hidden review", async () => {
  const poll = Promise.withResolvers(), decision = Promise.withResolvers();
  const { session: s, actions } = fixture(action => ({
    start: reviewing(spawn), state: poll.promise, approve: decision.promise,
  })[action]);
  await s.open();
  await s.start();
  const old = s.review, heartbeat = s.poll(), click = s.decide(old, true);
  await s.decide(old, true);
  await s.mute();
  poll.resolve(reviewing(replacement));
  await heartbeat;
  assert.equal(s.review, null);
  await s.hide();
  decision.resolve(reviewing(another));
  await click;
  await s.decide(old, false);
  assert.equal(s.review, null);
  assert.equal(s.focused, "");
  assert.deepEqual(actions(), ["ensure", "start", "state", "approve"]);
});

test("open and retry are idle, each Talk starts a unique session, hide only detaches", async () => {
  const { session: s, events, actions } = fixture();
  await s.open();
  await s.poll();
  assert.deepEqual(actions(), ["ensure"]);
  await s.start();
  const first = s.id;
  assert.match(first, /^[A-Za-z0-9_-]+$/);
  await s.start();
  await s.poll();
  await s.mute();
  assert.equal(s.state.muted, true);
  await s.mute();
  assert.equal(s.state.muted, false);
  await s.hide();
  await s.poll();
  await s.hide();
  assert.deepEqual(actions(), ["ensure", "start", "state", "mute", "mute"]);
  assert.ok(events.slice(1).every(([, id]) => id === first));
  assert.deepEqual(s.state.transcript, []);
  await s.open();
  await s.start();
  assert.notEqual(s.id, first);
  await s.end();
  assert.equal(s.state.status, "ended");
  assert.equal(s.id, null);
});

test("a late connection cannot take over the next call", async () => {
  const wait = Promise.withResolvers();
  let first = true;
  const { session: s, events } = fixture(action => {
    if (action === "start" && first) { first = false; return wait.promise; }
  });
  await s.open();
  const pending = s.start(), id = s.id;
  assert.equal(s.state.status, "connecting");
  await s.hide();
  assert.ok(!events.some(([action]) => action === "stop"));
  await s.open();
  await s.start();
  const second = s.id;
  wait.resolve(state("live", true));
  await pending;
  assert.equal(s.id, second);
  assert.equal(s.state.muted, false);
  assert.ok(!events.some(([action]) => action === "stop"));
});

test("an old heartbeat cannot undo mute and pending polls do not pile up", async () => {
  const wait = Promise.withResolvers();
  const { session: s, actions } = fixture(action => action === "state" ? wait.promise : null);
  await s.open();
  await s.start();
  const pending = s.poll();
  assert.equal(s.poll(), undefined);
  await s.mute();
  wait.resolve(state("live"));
  await pending;
  assert.deepEqual(actions(), ["ensure", "start", "state", "mute"]);
  assert.equal(s.state.muted, true);
});

test("socket failure detaches, warns about the live call, and can retry", async () => {
  const { session: s, actions } = fixture(action => {
    if (action === "state" || action === "stop") throw new Error("mock timeout");
  });
  await s.open();
  await s.start();
  await s.poll();
  assert.equal(s.state.status, "error");
  await s.poll();
  await s.start();
  await s.open();
  assert.equal(s.state.status, "idle");
  assert.deepEqual(actions(), ["ensure", "start", "state", "ensure"]);
});

test("bridge runs locally, bypasses proxies, sends JSON and rejects another session", async () => {
  const calls = [];
  const client = chatter(async (file, args, options) => {
    calls.push({ file, args, options });
    return { code: 0, stdout: JSON.stringify({ session_id: "mine" }) };
  }, "/mock project");
  await client.ensure();
  assert.deepEqual(calls[0].args, ["/mock project/drawer.py", "ensure"]);
  assert.equal(calls[0].file, "/usr/bin/python3");
  await client.request("state", "mine");
  await client.request("mute", "mine", { muted: true });
  await client.request("state", "mine", { focused: "t18" });
  await client.request("state", "mine", { focused: "" });
  await client.request("approve", "mine", { request_id: "req-2", approved: false });
  await client.request("start", "mine", { voice: "halo", focused: "t18" });
  for (const { file, args, options } of calls.slice(1)) {
    assert.equal(file, "/usr/bin/curl");
    assert.equal(options.on, undefined);
    assert.equal(args[0], "--disable");
    assert.equal(args[args.indexOf("--noproxy") + 1], "*");
    assert.equal(args[args.indexOf("--unix-socket") + 1], "/mock project/.runtime/drawer.sock");
  }
  assert.equal(calls[1].args.at(-1), "http://localhost/state?session_id=mine&focused=");
  assert.deepEqual(JSON.parse(calls[2].args.at(-2)), { session_id: "mine", muted: true });
  assert.equal(calls[3].args.at(-1), "http://localhost/state?session_id=mine&focused=t18");
  assert.equal(calls[4].args.at(-1), "http://localhost/state?session_id=mine&focused=");
  assert.equal(calls[5].args.at(-1), "http://localhost/approve");
  assert.deepEqual(JSON.parse(calls[5].args.at(-2)), { session_id: "mine", request_id: "req-2", approved: false });
  assert.deepEqual(JSON.parse(calls[6].args.at(-2)), { session_id: "mine", voice: "halo", focused: "t18" });
  await assert.rejects(client.request("state", "other"), /Unexpected session/);
  await client.attach();
  assert.equal(calls.at(-1).args.at(-1), "http://localhost/attach");
  assert.ok(!calls.at(-1).args.includes("--data-binary"));
});

test("English picker order and styles match the companion voices", () => {
  assert.deepEqual(accents.map(({ accent, voices }) => [accent, ...voices.map(v => v.name)]), [
    ["British", "Halo", "Vesper"], ["North American", "Gleam", "Meridian"],
    ["Southern U.S.", "Delta", "Cinder"], ["Irish", "Willow", "Stone"],
    ["Australian", "Pearl", "Ripple", "Quartz"], ["Indian", "Aabha"], ["Filipino", "Beacon"],
  ]);
  assert.equal(accents.flatMap(group => group.voices).map(v => v.style[0]).join(""), "FMFMFMFMFMFFM");
});

test("previews use only preview.py and a unique ID, without connecting or changing the voice", async () => {
  const executions = [];
  const bridge = chatter(async (...args) => { executions.push(args); return { code: 0 }; }, "/mock project");
  const picker = new VoicePicker(bridge);
  await picker.preview("ripple");
  await picker.preview("ripple");
  await picker.preview("unknown");
  assert.equal(executions.length, 2);
  const ids = executions.map(([, args]) => args[2]);
  assert.notEqual(ids[0], ids[1]);
  for (const [i, id] of ids.entries()) {
    assert.match(id, /^[A-Za-z0-9_-]{1,128}$/);
    assert.deepEqual(executions[i], ["/usr/bin/python3", ["/mock project/preview.py", "play", id, "ripple"], { timeout: 12000 }]);
  }
  await bridge.stopPreview(ids[0]);
  assert.deepEqual(executions[2][1], ["/mock project/preview.py", "stop", ids[0]]);
  assert.equal(picker.previewing, null);
  assert.equal(picker.selected.id, "halo");
});

test("only Talk sends the saved lowercase voice, even when previewing another name", async () => {
  const values = { voice: "old-unknown-name" };
  const storage = { getItem: k => values[k], setItem: (k, v) => { values[k] = v; } };
  const events = [], stop = Promise.withResolvers(), play = Promise.withResolvers();
  const bridge = {
    async ensure() {},
    async attach() { return state("idle"); },
    playPreview(id, voice) { events.push(["play", id, voice]); return play.promise; },
    stopPreview(id) { events.push(["stop", id]); return stop.promise; },
    async request(action, id, data) { events.push([action, data]); return state("live"); },
  };
  const s = new VoiceSession(bridge, storage);
  assert.equal(s.picker.selected.id, "halo");
  await s.open();
  await s.picker.choose("quartz");
  assert.equal(new VoicePicker(bridge, storage).selected.name, "Quartz");
  assert.deepEqual(events, []);
  const preview = s.picker.preview("stone");
  const start = s.start();
  const id = events[0][1];
  assert.deepEqual(events, [["play", id, "stone"], ["stop", id]]);
  play.resolve();
  await preview;
  assert.equal(s.id, null);
  stop.resolve();
  await start;
  assert.deepEqual(events[2], ["start", { voice: "quartz", focused: "" }]);
  await s.poll();
  await s.mute();
  await s.end();
  assert.deepEqual(events.slice(3), [["state", { focused: "" }], ["mute", { muted: true }], ["stop", undefined]]);
});

test("rapid preview switches serialize, ignore late completions and allow explicit cancellation", async () => {
  const plays = [], stops = [];
  const picker = new VoicePicker({
    playPreview(id, voice) {
      const done = Promise.withResolvers();
      plays.push({ id, voice, done });
      return done.promise;
    },
    stopPreview(id) {
      const done = Promise.withResolvers();
      stops.push({ id, done });
      return done.promise;
    },
  });
  const a = picker.preview("halo");
  const b = picker.preview("stone");
  const c = picker.preview("beacon");
  assert.equal(stops.length, 1);
  assert.equal(stops[0].id, plays[0].id);
  assert.equal(plays.length, 1);
  stops[0].done.resolve();
  await b;
  assert.deepEqual(plays.map(p => p.voice), ["halo", "beacon"]);
  plays[0].done.resolve();
  await a;
  assert.equal(picker.previewing, "beacon");
  const cancel = picker.preview("beacon");
  assert.equal(stops[1].id, plays[1].id);
  stops[1].done.resolve();
  plays[1].done.resolve();
  await Promise.all([c, cancel]);
  assert.equal(picker.previewing, null);
  assert.equal(plays.length, 2);
});

test("hiding during preview shutdown cancels a queued Talk", async () => {
  const stop = Promise.withResolvers(), play = Promise.withResolvers();
  const events = [];
  const s = new VoiceSession({
    async ensure() {},
    async attach() { return state("idle"); },
    playPreview() { return play.promise; },
    stopPreview(id) { events.push("stop"); return stop.promise; },
    async request(action) { events.push(action); return state("live"); },
  });
  await s.open();
  const preview = s.picker.preview("halo"), start = s.start(), hide = s.hide();
  stop.resolve();
  play.resolve();
  await Promise.all([preview, start, hide]);
  assert.deepEqual(events, ["stop"]);
  assert.equal(s.state.status, "closed");
});

test("preview errors stay local and a failed stop prevents a paid start", async () => {
  const play = Promise.withResolvers();
  const picker = new VoicePicker({
    playPreview: (_, voice) => voice === "aabha" ? Promise.reject(Error("missing")) : play.promise,
    async stopPreview() { throw Error("stop failed"); },
  });
  await picker.preview("aabha");
  assert.match(picker.error, /Aabha preview unavailable/);
  const playing = picker.preview("pearl");
  await picker.talk(() => assert.fail("Talk must wait for a successful stop"));
  assert.match(picker.error, /stop/);
  assert.equal(picker.previewing, "pearl");
  play.resolve();
  await playing;
  assert.equal(picker.previewing, null);
});

test("Pause waits for confirmed close, sleeps without polling and resumes with only the source ID", async () => {
  const transcript = [{ role: "user", text: "A private sentence" }];
  const wait = Promise.withResolvers();
  let response = state("live", true);
  const { session: s, events, actions } = fixture(() => response, () => "t7");
  await s.open();
  await s.start();
  const first = s.id;
  response = wait.promise;
  const late = s.poll();
  response = state("stopping", true);
  await s.pause();
  await s.pause();
  await s.resume();
  wait.resolve(state("live"));
  await late;
  assert.equal(s.state.status, "pausing");
  response = { ...state("paused", true), transcript, cost_usd: 0.125, elapsed_ms: 150000 };
  await s.poll();
  assert.equal(s.id, null);
  assert.equal(s.state.status, "paused");
  await s.poll();
  await s.start();
  assert.deepEqual(actions(), ["ensure", "start", "state", "pause", "state"]);
  assert.equal(s.state.cost_usd, 0.125);
  assert.deepEqual(s.state.transcript, transcript);
  response = { ...response, status: "live" };
  await s.resume();
  await s.resume();
  assert.notEqual(s.id, first);
  assert.equal(s.state.muted, true);
  assert.deepEqual(events.at(-1), ["start", s.id, { voice: "halo", focused: "t7", resume_from: first }]);
  assert.ok(!JSON.stringify(events).includes("private sentence"));
  assert.equal(actions().length, 6);
});

test("Retry a failed resume, then End forgets the break and Talk starts fresh", async () => {
  let response = state("live");
  const { session: s, events } = fixture(() => response);
  await s.open();
  await s.start();
  const source = s.id;
  response = state("paused");
  await s.pause();
  response = { ...state("error"), error: "Offline", retry_resume: true };
  await s.resume();
  assert.equal(s.state.status, "paused");
  assert.equal(s.state.error, "Offline");
  response = state("live");
  await s.resume();
  assert.equal(events.at(-1)[2].resume_from, source);
  const next = s.id;
  response = state("paused");
  await s.pause();
  response = state("ended");
  await s.end();
  await s.resume();
  assert.deepEqual(events.at(-1).slice(0, 2), ["stop", next]);
  response = state("live");
  await s.start();
  assert.ok(!("resume_from" in events.at(-1)[2]));
});

test("An unconfirmed disconnect never advertises a successful pause", async () => {
  const { session: s } = fixture(action => action === "pause"
    ? { ...state("error"), error: "Close unconfirmed" } : null);
  await s.open();
  await s.start();
  await s.pause();
  assert.equal(s.state.status, "error");
  assert.equal(s.id, null);
  assert.equal(s.resume(), undefined);
});

test("a fresh Herdr client rejoins live or paused Chatter without starting a second session", async () => {
  const events = [];
  let current = { ...state("live", true), session_id: "existing", voice: "gleam",
    transcript: [{ role: "user", text: "Remember this" }], cost_usd: 1.25,
    activity: [{ id: "old", kind: "tool", tool: "spawn_agent", target: "t6", label: "Launched", status: "done" }] };
  const bridge = {
    async ensure() {}, async attach() { return current; },
    async request(action, id, data) {
      events.push([action, id, data]);
      return action === "start" ? state("live") : current;
    }
  };
  const a = new VoiceSession(bridge);
  await a.open();
  assert.equal(a.id, "existing");
  assert.equal(a.state.muted, true);
  a.showSpawns({ terminals: () => assert.fail("old agent launch replayed") });
  await a.hide();
  const b = new VoiceSession(bridge);
  await b.open();
  assert.equal(b.state.transcript[0].text, "Remember this");
  assert.equal(b.state.cost_usd, 1.25);
  assert.deepEqual(events, []);
  current = { ...current, status: "stopping", pausing: true };
  await b.poll();
  assert.equal(b.state.status, "pausing");
  await b.hide();
  current = { ...current, status: "paused", pausing: false };
  const c = new VoiceSession(bridge);
  await c.open();
  assert.equal(c.state.status, "paused");
  assert.equal(c.id, null);
  await c.resume();
  assert.notEqual(c.id, "existing");
  assert.deepEqual(events.at(-1), ["start", c.id, { voice: "gleam", focused: "", resume_from: "existing" }]);
});
