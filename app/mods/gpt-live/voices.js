// The order here also defines the order in the English voice picker.
export const accents = [
  ["British", "Halo", "Vesper"],
  ["North American", "Gleam", "Meridian"],
  ["Southern U.S.", "Delta", "Cinder"],
  ["Irish", "Willow", "Stone"],
  ["Australian", "Pearl", "Ripple", "Quartz"],
  ["Indian", "Aabha"],
  ["Filipino", "Beacon"],
].map(([accent, ...names]) => ({
  accent,
  voices: names.map((name, i) => ({
    name, accent, id: name.toLowerCase(),
    style: i === 1 || name === "Beacon" ? "Masculine" : "Feminine",
  })),
}));
const voices = accents.flatMap(group => group.voices);
const find = id => voices.find(voice => voice.id === id);

export class VoicePicker {
  constructor(bridge, storage) {
    this.bridge = bridge;
    this.storage = storage;
    this.selected = find(storage?.getItem("voice")) ?? voices[0];
    this.revision = 0;
  }

  choose(id) {
    const voice = find(id);
    if (!voice) return;
    this.selected = voice;
    this.storage?.setItem("voice", id);
    return this.stop();
  }

  preview(id) {
    if (find(id)) return this.switchTo(id === this.previewing ? null : id);
  }

  stop() { return this.switchTo(null); }

  talk(start) { return this.switchTo(null, start); }

  // Share one in-flight stop. A newer choice or a hide invalidates everything
  // waiting behind it, including a pending Talk. Playback itself may finish
  // before or after the stop command, so guard its completion separately.
  async switchTo(id, start) {
    const revision = ++this.revision;
    this.previewing = id;
    this.error = null;
    const old = this.active;
    if (old) {
      try {
        old.stopping ??= this.bridge.stopPreview(old.id);
        await old.stopping;
      } catch {
        old.stopping = null;
        if (old.finished && this.active === old) this.active = null;
        if (revision === this.revision) {
          this.previewing = this.active?.voice;
          this.error = "Couldn’t stop the preview. Try again.";
        }
        return;
      }
      if (this.active === old) this.active = null;
    }
    if (revision !== this.revision) return;
    if (start) return start(this.selected.id);
    if (!id) return;
    const sample = { voice: id, id: "preview_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2) };
    this.active = sample;
    try {
      await this.bridge.playPreview(sample.id, id);
    } catch {
      if (revision === this.revision) this.error = find(id).name + " preview unavailable.";
    } finally {
      sample.finished = true;
      if (this.active === sample && !sample.stopping) {
        this.active = null;
        this.previewing = null;
      }
    }
  }
}
