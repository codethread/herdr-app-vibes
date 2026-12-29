// One target per gesture. GPUI owns all the frames between targets.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";

export const ink = "#131417";
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const box = (x, y, w, h) => div().absolute().left(x).top(y).w(w).h(h);
export const icon = (name, size) => svg("mods/kinetic/" + name + ".svg").size(size).flex_none();
export const mono = (text, size = 12) => div().font_family("Menlo").text_size(size)
  .whitespace_nowrap().child(text);
const range = n => Array.from({length: n}, (_, i) => i);
const springs = [
  { response: 280, damping: 1 }, { response: 540, damping: 0.52 }, { response: 850, damping: 0.28 },
];
const durations = [180, 450, 950];
const periods = [2600, 1400, 660];
const turns = [12000, 5200, 1900];

export const scenes = [
  {
    title: "Elastic", color: "#d0f956", method: ".spring()", mark: "elastic",
    hint: "Click or drag to pull the spring", action: "Throw",
    options: ["Tight", "Bouncy", "Loose"],
    note: "Every ring follows its own target. Lower damping lets it overshoot.",
    code: p => [".spring(\"left\", {", "  response: " + springs[p].response + ",",
                "  damping: " + springs[p].damping, "})"],
    draw: elastic,
  }, {
    title: "Cascade", color: "#91aeff", method: ".transition()", mark: "cascade",
    hint: "Click to flip the skyline", action: "Flip",
    options: ["Quick", "Smooth", "Slow"],
    note: "One state change sets all the heights. Each bar starts 24 ms after its neighbour.",
    code: p => [".transition(\"height\", {", "  duration: " + durations[p] + ",",
                "  delay: i * 24,", "  easing: \"ease-in-out\"", "})"],
    draw: cascade,
  }, {
    title: "Pulse", color: "#ff885f", method: ".loop()", mark: "pulse",
    hint: "Click to stop or start the wave", action: "Stop",
    options: ["Drift", "Ripple", "Rapid"],
    note: "The bars share a clock. Opposite targets make the wave fold through its centre.",
    code: p => [".loop(\"top\", {", "  from: y, to: travel - y,", "  period: " + periods[p], "})"],
    draw: pulse,
  }, {
    title: "Orbit", color: "#d2b4ff", method: ".spin()  .frames()", mark: "orbit",
    hint: "Click to stop or start the rotors", action: "Stop",
    options: ["Slow", "Cruise", "Fast"],
    note: "The SVG turns once per period. A separate native text animation steps through the phases.",
    code: p => [".spin(" + turns[p] + ")", "", "// Phase readout", ".frames(phases, " + Math.round(turns[p] / 8) + ")"],
    draw: orbit,
  },
];

function elastic(w, h, preset, state) {
  const r = Math.max(6, Math.min(w / 9, h * .245));
  const head = state.point;
  const dir = head.x > .5 ? 1 : -1;
  const n = 18;
  return range(n).map(i => {
    const t = i / (n - 1);
    const x = r + (w - 2*r) * ((1-t) * (dir > 0 ? .04 : .96) + head.x * t);
    const y = r + (h - 2*r) * ((1-t) * .47 + head.y*t + .34*Math.sin(t*2*Math.PI)*dir);
    const radius = r * (.66 + .34*t);
    const spring = {...springs[preset], response: springs[preset].response + (n-1-i)*20};
    const ring = box(x-radius, y-radius, 2*radius, 2*radius).id("coil-" + i).rounded_full()
      .border(Math.max(2, radius * .055)).border_color(ink).spring("left", spring).spring("top", spring);
    if (i === n-1) {
      ring.bg(ink).flex().justify_center().items_center().child(h_flex().gap(radius*.17)
        .children([0,1].map(() => div().w(radius*.16).h(radius*.42).rounded_full().bg(scenes[0].color))));
    }
    return ring;
  });
}

function cascade(w, h, p, state) {
  const n = 26, dx = w/n;
  return range(n).map(i => {
    const a = i/(n-1);
    const v = .5 + .38*Math.sin(2*Math.PI*a) + .09*Math.cos(5*Math.PI*a);
    return div().id("bar-" + i).absolute().bottom(0).left(i*dx).w(dx*.85)
      .h(h*(state.flip ? 1-v : v)).bg(ink).rounded(Math.min(7, dx*.28))
      .transition("height", {duration: durations[p], delay: i*24, easing: "ease-in-out"});
  });
}

function pulse(w, h, p, state) {
  const n = 29, dx = w/n, travel = h*.66;
  return range(n).map(i => {
    const y = travel*(.5+.48*Math.sin(i*.32));
    const bar = box(dx*i, y, dx*.75, h-travel)
      .rounded_full().bg(ink).id("pulse-" + i);
    return state.paused[2] ? bar : bar.loop("top", {from: y, to: travel-y, period: periods[p]});
  });
}

function orbit(w, h, p, state) {
  const phases = ["◐  01", "◓  02", "◑  03", "◒  04", "◐  05", "◓  06", "◑  07", "◒  08"];
  const size = Math.min(w / 2.6, h);
  const rotors = [0,1,2].map(i => {
    const d = i === 1 ? size : size*.7;
    const mark = icon("rotor", d).id("rotor-" + i).absolute()
      .left(w/2-d/2+(i-1)*size*.92).top((h-d)/2);
    return state.paused[3] ? mark : mark.spin(turns[p] * (i === 1 ? 1 : .55));
  });
  const dial = div().id("phase").font_family("Menlo").text_size(12).absolute().left(0).top(0);
  return [...rotors, state.paused[3] ? dial.child("HOLD") : dial.frames(phases, Math.round(turns[p]/8))];
}
