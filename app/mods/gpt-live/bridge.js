// Only Chatter owns the microphone, audio session and credentials. All
// requests go to a local Unix socket, including when a remote tab is active.
export function chatter(exec, project) {
  async function preview(...args) {
    const result = await exec("/usr/bin/python3", [project + "/preview.py", ...args], { timeout: 12000 });
    if (result.code !== 0) throw new Error("Preview unavailable.");
  }
  return {
    playPreview: (id, voice) => preview("play", id, voice),
    stopPreview: id => preview("stop", id),

    async ensure() {
      const result = await exec("/usr/bin/python3", [project + "/drawer.py", "ensure"], { timeout: 32000 });
      if (result.code !== 0) throw new Error(result.stderr.trim().slice(-240) || "Chatter could not start.");
    },

    async attach() {
      const result = await exec("/usr/bin/curl", ["--disable", "--silent", "--show-error", "--max-time", "2",
        "--noproxy", "*", "--unix-socket", project + "/.runtime/drawer.sock", "http://localhost/attach"],
        { timeout: 2500 });
      if (result.code !== 0) throw new Error("Cannot reach Chatter.");
      return JSON.parse(result.stdout);
    },

    async request(action, id, data = {}) {
      const args = ["--disable", "--silent", "--show-error", "--max-time", "2", "--noproxy", "*",
        "--unix-socket", project + "/.runtime/drawer.sock"];
      const query = action === "state"
        ? "?session_id=" + encodeURIComponent(id) + "&focused=" + encodeURIComponent(data.focused ?? "")
        : "";
      if (!query) args.push("--header", "Content-Type: application/json",
        "--data-binary", JSON.stringify({ session_id: id, ...data }));
      args.push("http://localhost/" + action + query);
      const result = await exec("/usr/bin/curl", args, { timeout: 2500 });
      if (result.code !== 0) throw new Error("Cannot reach Chatter.");
      const reply = JSON.parse(result.stdout);
      if (reply.session_id !== id) throw new Error("Unexpected session.");
      return reply;
    },
  };
}
