import { VoicePicker } from "./voices.js";

const phases = ["idle", "connecting", "live", "stopping", "paused", "ended", "error"];
const fresh = status => ({ status, elapsed_ms: 0, muted: false, transcript: [], input_level: 0, output_level: 0 });
const newId = () => "herdr_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2);
const address = /^t[0-9a-z]{1,20}$/;

export function costLabel(state) {
  const usd = state.cost_usd;
  if (!Number.isFinite(usd) || usd < 0) return "";
  const amount = usd > 0 && usd < 0.01 ? "<$0.01" : "$" + usd.toFixed(2);
  return state.cost_estimated === true ? "Est. " + amount : amount;
}

const outcomes = ["running", "waiting", "done", "failed", "cancelled"];
export function recentActivity(items) {
  const rows = [], seen = new Set();
  if (!Array.isArray(items)) return rows;
  // Snapshots are already newest first. Keep only display metadata and
  // the newest version of each item, never append a row on every tick.
  for (const item of items) {
    if (!item || typeof item.id !== "string" || !item.id || seen.has(item.id) ||
        !["delegation", "tool"].includes(item.kind) || !outcomes.includes(item.status) ||
        typeof item.label !== "string" || !item.label.trim()) continue;
    const { id, kind, label, status, tool, target, duration_ms } = item;
    rows.push({ id, kind, label, status,
      tool: typeof tool === "string" ? tool : "",
      target: typeof target === "string" ? target : "",
      duration_ms: Number.isFinite(duration_ms) && duration_ms >= 0 ? duration_ms : null });
    seen.add(id);
    if (rows.length === 24) break;
  }
  return rows;
}

export function activitySummary(rows, ended) {
  const active = ended ? [] : rows.filter(row => row.status === "running" || row.status === "waiting");
  return { item: active[0] ?? rows[0], activeCount: active.length };
}

export function durationLabel(ms) {
  if (ms == null) return "";
  if (ms < 1000) return Math.floor(ms) + " ms";
  if (ms < 60000) return (Math.floor(ms / 100) / 10) + " s";
  return Math.floor(ms / 60000) + "m " + Math.floor(ms / 1000 % 60) + "s";
}

// focused().agent can describe a separate agent block even when a shell
// has the keyboard. Match the actual terminal (including a shown replacement).
export function focusedAgent(focus, agents) {
  const id = focus?.shown ?? focus?.terminal;
  return typeof id === "string" && address.test(id) && agents.some(a => a.address === id) ? id : "";
}

// Hidden layout blocks stay mounted and keep their timers. Inspect the
// entire path so hiding an ancestor or switching a stack also cuts the lease.
export function drawerShown(node) {
  if (!node || node.hidden) return false;
  if (node.id === "gpt-live") return node.content?.mod === "gpt-live";
  return node.children?.some(child =>
    (node.type !== "stack" || child.id === node.active) && drawerShown(child)) ?? false;
}

export class VoiceSession {
  constructor(bridge, storage, readFocus = () => "") {
    this.bridge = bridge;
    this.readFocus = readFocus;
    this.reviewSerial = 0;
    this.clearAgentState();
    this.picker = new VoicePicker(bridge, storage);
    this.state = fresh("closed");
    this.revision = 0;
    this.id = null;
  }

  async open() {
    if (!["closed", "error"].includes(this.state.status)) return;
    const revision = ++this.revision;
    this.state = fresh("opening");
    try {
      await this.bridge.ensure();
      if (revision !== this.revision) return;
      const reply = await this.bridge.attach();
      if (revision !== this.revision) return;
      if (reply.status === "idle") {
        this.state = fresh("idle");
        return;
      }
      if (!["live", "connecting", "paused", "stopping"].includes(reply.status) ||
          !/^[A-Za-z0-9_-]{1,128}$/.test(reply.session_id ?? "") || !Array.isArray(reply.transcript))
        throw new Error("Invalid Chatter session.");
      this.state = { ...reply, activity: recentActivity(reply.activity) };
      // An already completed launch must not steal focus on every reattach.
      for (const item of this.state.activity)
        if (item.tool === "spawn_agent" && item.status === "done")
          this.spawns.set(item.id, { target: item.target, handled: true });
      if (reply.status === "paused") {
        this.saved = { id: reply.session_id, state: this.state };
      } else {
        if (reply.pausing) this.state.status = "pausing";
        this.id = reply.session_id;
        this.updateReview();
      }
    } catch (error) {
      if (this.revision === revision)
        this.state = { ...fresh("error"), error: error.message || "Could not start Chatter." };
    }
  }

  get canChoose() {
    return this.state.status === "idle" || this.state.status === "ended";
  }

  clearAgentState() {
    this.focused = "";
    this.review = null;
    this.retired = new Set();
    this.spawns = new Map();
  }

  // The core may publish a newly launched terminal a few heartbeats after
  // Chatter reports success. Retry discovery briefly, never a focus command.
  showSpawns({ terminals, panes, run, notify }, now = Date.now()) {
    if (!this.id || this.state.status !== "live") return;
    for (const item of [...(this.state.activity ?? [])].reverse()) {
      const { id, target } = item;
      if (item.kind !== "tool" || item.tool !== "spawn_agent" || item.status !== "done" ||
          !address.test(target)) continue;
      const entry = this.spawns.get(id) ?? { target, deadline: now + 3000 };
      if (entry.handled || target !== entry.target) continue;
      this.spawns.set(id, entry);
      const live = terminals().some(t => t.address === target && t.state === "live");
      if (!live && now < entry.deadline) continue;
      entry.handled = true;
      if (live && now <= entry.deadline) {
        const existing = panes().find(p => p.terminal === target);
        try {
          if (existing) run("pane.focus", { pane: existing.pane });
          else run("terminal.keep", { terminal: target, place: "tab" });
          continue;
        } catch { /* A terminal can exit between lookup and navigation. */ }
      }
      notify({ level: "warning", title: "GPT-Live couldn’t open " + target,
        body: "The agent tab was unavailable. Check Herdr’s terminal list." });
    }
  }

  currentFocus() {
    this.focused = this.readFocus() ?? "";
    return this.focused;
  }

  start(stillVisible = () => true) {
    if (!this.canChoose) return;
    return this.picker.talk(voice => {
      if (!this.canChoose || !stillVisible()) return;
      this.id = newId();
      this.state = fresh("connecting");
      return this.exchange("start", { voice, focused: this.currentFocus() });
    });
  }

  poll() {
    if (this.id && !this.pending)
      return this.exchange("state", { focused: this.currentFocus() });
  }

  // Keep the same immutable review across identical heartbeats. If the
  // request changes or disappears, retire its ID for the rest of this call.
  updateReview() {
    const next = this.state.status === "live" && this.state.pending_action;
    const old = this.review;
    if (old && next && old.id === next.id && old.kind === next.kind &&
        old.target === next.target && old.text === next.text) return;
    if (old) this.retired.add(old.id);
    this.review = null;
    // Chatter handles messages and interruptions directly. Never send a
    // decision for them, even if an older bridge presents one for review.
    if (!next || next.kind !== "spawn_agent" || next.target !== "New Codex" ||
        typeof next.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(next.id) || this.retired.has(next.id) ||
        typeof next.text !== "string" || !next.text.trim() || next.text.length > 1200) return;
    const { id, kind, target, text } = next;
    this.review = Object.freeze({ id, kind, target, text, session: this.id, serial: ++this.reviewSerial });
  }

  decide(review, approved) {
    if (!review || review !== this.review || review.kind !== "spawn_agent" ||
        review.session !== this.id || this.state.status !== "live" || typeof approved !== "boolean" ||
        (this.pending && this.pending !== "state") || this.retired.has(review.id)) return;
    this.retired.add(review.id);
    this.review = null;
    return this.exchange("approve", { request_id: review.id, approved });
  }

  mute() {
    if (this.state.status === "live" && this.pending !== "mute" && this.pending !== "approve")
      return this.exchange("mute", { muted: !this.state.muted });
  }

  pause() {
    if (this.state.status !== "live" || (this.pending && this.pending !== "state")) return;
    this.clearAgentState();
    this.state = { ...this.state, status: "pausing" };
    return this.exchange("pause");
  }

  resume() {
    if (this.state.status !== "paused" || !this.saved) return;
    this.id = newId();
    this.state = { ...this.saved.state, status: "connecting", activity: [] };
    return this.exchange("start", { voice: this.saved.state.voice ?? this.picker.selected.id, focused: this.currentFocus(),
      resume_from: this.saved.id });
  }

  end() {
    if (this.state.status === "paused") {
      const id = this.saved.id;
      this.saved = null;
      this.state = { ...this.state, status: "ended" };
      return this.exchangeEnd(id);
    }
    if (!this.id || ["pausing", "stopping"].includes(this.state.status)) return;
    this.saved = null;
    this.review = null;
    this.state = { ...this.state, status: "stopping" };
    return this.exchange("stop");
  }

  // Detach only. Chatter owns the call even if this view is destroyed.
  hide() {
    this.saved = null;
    this.revision++;
    this.clearAgentState();
    this.id = this.pending = null;
    this.state = fresh("closed");
    return this.picker.stop();
  }

  async exchangeEnd(id) {
    const revision = ++this.revision;
    try { await this.bridge.request("stop", id); }
    catch {
      if (revision === this.revision)
        this.state = { ...fresh("error"), error: "Could not confirm End. Reconnect to check Chatter." };
    }
  }

  async exchange(action, data) {
    const id = this.id, revision = ++this.revision;
    this.pending = action;
    let reply;
    try {
      reply = await this.bridge.request(action, id, data);
      if (!phases.includes(reply.status) || !Array.isArray(reply.transcript))
        throw new Error("Invalid voice state.");
    } catch {
      if (this.revision !== revision) return;
      this.id = this.pending = null;
      this.clearAgentState();
      this.saved = null;
      this.state = { ...this.state, status: "error",
        error: "Lost contact. Your call may still be live. Check Chatter in the Mac menu bar." };
      return;
    }
    // A late heartbeat must never undo a mute or resurrect a closed call.
    if (revision !== this.revision) return;
    this.pending = null;
    if ((this.state.status === "pausing" || reply.pausing) && reply.status === "stopping") {
      // Keep polling until the helper receives session.closed.
      this.state = { ...reply, status: "pausing" };
      return;
    }
    if (reply.status === "paused") {
      this.id = null;
      this.clearAgentState();
      this.state = reply;
      this.saved = { id, state: reply };
      return;
    }
    if (reply.status === "live") this.saved = null;
    // The stop acknowledgement may omit the last cumulative usage snapshot.
    // Starting a new call always replaces the entire state before the request.
    if (reply.cost_usd === undefined && costLabel(this.state)) {
      reply = { ...reply, cost_usd: this.state.cost_usd, cost_estimated: this.state.cost_estimated };
    }
    const rows = recentActivity(reply.activity);
    const ending = action === "stop" || ["idle", "ended", "stopping"].includes(reply.status);
    if (!rows.length && (ending || reply.activity == null))
      reply = { ...reply, activity: this.state.activity ?? [] };
    else reply = { ...reply, activity: rows };
    this.state = reply;
    if (reply.status === "error") {
      this.id = null;
      this.clearAgentState();
      if (this.saved && reply.retry_resume)
        this.state = { ...this.saved.state, error: reply.error };
      else this.saved = null;
    } else if (ending) {
      this.id = null;
      this.clearAgentState();
      this.state = { ...reply, status: "ended" };
    } else this.updateReview();
  }
}
