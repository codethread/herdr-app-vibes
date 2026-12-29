# Herdr background and mod animation costs

For gentle movement inside a panel, start with **one clipped sprite sheet at 1–2 fps**. For an image behind a normal terminal, keep a static base and change the foreground or the whole image occasionally. Herdr saves layout stack selections, which makes continuous background changes expensive. A GIF is the simplest option when a mod only appears briefly.

## Results on the M4

The table shows mean Herdr CPU use, with **100% equal to one core**. It includes idle work. Herdr advances every frame internally.

| Surface and method | 1 fps | 2 fps | 4 fps | 8 fps | Terminal rows |
|---|---:|---:|---:|---:|---:|
| Background sprite swap, transparent PNG | 1.57% | 2.90% | 5.54% | 12.05% | 31 |
| Background image swap, full PNG | 1.88% | 2.90% | 5.69% | 10.04% | 31 |
| Mod GIF, native playback | 9.59% | 9.64% | 9.72% | 9.39% | 19 |
| Mod sprite swap, one clipped sheet | 0.59% | 0.80% | 1.46% | 2.44% | 19 |
| Sheet behind a frameless tab (experimental) | 0.70% | 0.87% | 1.45% | 2.50% | 31 |

The first two methods keep the regular terminal layout. The fifth changes how Herdr presents the terminal.

The still terminal used **0.27%** and the still panel used **0.33%**. The window was 814 × 623 logical pixels. A bottom panel took 222 px, reducing the terminal from 31 to 19 rows. A sprite inside an existing header or sidebar only needs space within that element.

### Background sprites

Place a static image on the root. Each child of a layout stack shows the active tab and has its own transparent PNG background. The PNGs share the same canvas and fit as the root so only their painted pixels change. Switch children with `run("layout.select", {stack: "scenes", child: "pic" + index})` in a mod outside the stack. Use a transparent pane frame and adjust `terminal_opacity` for legibility. Opaque terminal cells can hide the art.

These sprites are **individual PNGs**. Herdr 0.1.21 exposes `cover` and `contain` for a layout background and no source rectangle to select a cell in one sheet. Transparent pixels save file space, though a decoded image still has the dimensions of the whole canvas.

### Whole background images

Use the same stack with complete pictures. The test kept the first image behind the stack to avoid showing black during a load. Some background samples showed the base image briefly between frames. A layout stack is useful for a few predeclared choices. For a large daily schedule, [Daylight](daylight/README.md) already handles occasional file changes. No Daylight code ran in this benchmark.

### GIFs in a mod

Draw `image("mods/your-mod/water.gif").id("water").w(814).h(222)`. Herdr advances the GIF itself. In the tested version, an animated GIF used directly as a layout or pane background stays on frame one. In a visible mod, long frame delays did little to reduce CPU.

### Sprite sheets in a mod

The measured method uses a native layout trick. Herdr's `.frames()` cycles text. Each invisible text frame has a different line count, so it pushes a vertical sheet by a whole frame height. A stationary parent clips the sheet. The path and element ID remain fixed. No JavaScript timer, per-frame notification or image replacement is needed.

```js
import { div, image } from "gpui-kit";
import { v_flex } from "gpui-base";

// Use inside render(). Sheet cells run top to bottom.
function sprite(path, width, height, count, fps) {
  const steps = Array.from({length: count}, (_, i) =>
    Array(count - i).fill("x").join("\n"));
  const spacer = div().id("spacer").w(width).flex_none()
    .text_size(1).text_color("#00000000").line_height(height)
    .frames(steps, 1000 / fps);
  const sheet = image(path).id("strip").flex_none().w(width).h(count * height);
  return div().relative().w(width).h(height).overflow_hidden()
    .child(v_flex().absolute().w(width).top(-count * height).left(0)
      .child(spacer).child(sheet));
}
```

For the 1 fps example the vertical sheet measures 814 × 1,776 px. Call `sprite("mods/ripple/s1.png", 814, 222, 8, 1)`. Give multiple copies distinct IDs. This depends on native text measurement at zoom 1. Test other zoom levels and future Herdr builds for partial cells or bleed. Long strips may exceed GPU image limits. A stable image path alone cannot guarantee GPU residency.

For the background tests, a separate 1 px layout block held a native text element with 1–N lines, 1 px type and a line height of 2. Its `.on_size_change()` selected `Math.round(height / 2) - 1`, skipping unchanged indices. The block checked `window()?.visible` before drawing the clock. The callback goes through the layout command path once per change.

## Storage and write activity

The sheet moved from approximately 2.94% of one core at 1 fps with a fresh CLI process per step to **0.59%** with native playback. At 8 fps the earlier CLI experiment consumed about 20.1%, including the caller. It repeated eight frames each second. The native 8 fps test used 64 distinct frames over eight seconds. These earlier figures give context for the cost of launching processes.

| Method | 1 fps files | 8 fps files | 1 fps writes | 8 fps writes |
|---|---:|---:|---:|---:|
| Background sprite swap, transparent PNG | 295 KiB | 2,363 KiB | 17.5 KiB/s | 270.2 KiB/s |
| Background image swap, full PNG | 551 KiB | 4,404 KiB | 21.0 KiB/s | 256.9 KiB/s |
| Mod GIF, native playback | 99 KiB | 353 KiB | 0.0 KiB/s | 0.0 KiB/s |
| Mod sprite swap, one clipped sheet | 271 KiB | 2,164 KiB | 0.0 KiB/s | 0.0 KiB/s |
| Sheet behind a frameless tab (experimental) | 271 KiB | 2,164 KiB | 0.0 KiB/s | 0.0 KiB/s |

File sizes cover the animation assets, excluding the static base, layout and scripts. Writes are process-level logical writes per second. They include filesystem accounting and cannot predict physical SSD wear. Both stack methods changed the layout state file repeatedly. The mod sheet has no selection state to save.

In the trial CSV, `alpha` and `bg` are the two stacks. `gif` and `sheet` are panels. `under` is the frameless tab. `static` and `still` are the two idle references. The separate `crop` and `half` trials use smaller versions of the sheet. Memory at the end of a trial includes cached assets from earlier trials.

### Reducing sprite sheet memory

The 64-frame sheet has 44.1 MiB of RGBA pixels. Cropping each frame to the moving region plus a small margin (482 × 198 px at x = 164, y = 402 in the original 814 × 624 scene) cuts this to **23.3 MiB**. A separate 8 fps trial used 2.38% of a core. For pixel art, each 2 × 2 group also held four identical pixels. Storing that crop at 241 × 99 reduces the raw pixels to **5.8 MiB**, with 2.39% CPU in a single trial. Upscaling softened the edges slightly. The raw sizes exclude decoding copies and GPU allocations. Prefer the full-resolution crop for sharper edges.

## Experimental full-height sheet

An active tab can occupy a transparent, frameless overlay above a static root and a native sheet mod. The terminal spans the mod's drawing area. This avoids stack selection entirely and keeps the full 31 rows in this window. In the test layout a separate host mod opened this window once, in its initial size callback.

```js
openOverlay({
  kind: "window", frame: "none", width: 1, height: 1, at: {x: 0, y: 0},
  layout: {
    type: "block", id: "foreground", background: "#00000000",
    content: {tab: "active"}
  }
});
```

Use this as a prototype for a dedicated scene. A window overlay has its own mouse, focus, dragging and dismissal rules. A layout switch closes it. Test keyboard focus, text selection, splits, resizing and recovery before adopting it for daily use. The test validates rendering and dimensions. It does not establish interaction parity with a regular tab block.

In a second test tab, text on rows 25 and 31 remained visible over the water. Switching back to the first tab by command restored its content. An 8 fps screenshot sequence passed from frame 63 to frame 0 in order. The sampled water pixels matched their source frames.

## Measurement notes

- Apple M4, macOS, Herdr 0.1.21, zoom 1. One visible isolated window at 1628 × 1246 physical pixels with one visible idle terminal and hidden cursor. Normal use with more panes, text output or another display scale can change the result.
- One eight-second lake loop sampled at 1, 2, 4 and 8 fps gives 8, 16, 32 and 64 frames respectively. The background PNGs are 814 × 624. Mod frames are 814 × 222. A single vertical PNG contains all frames for each sheet rate.
- Two eight-second trials per main condition, reversing mode and rate order on the second pass. The frameless tab ran separately at the same rates in both directions. Each trial began after layout settling. CPU is process user plus system time divided by elapsed wall time. Measurements exclude baking, the observer, the terminal core, the compositor and GPU work.
- Screenshots were collected separately and compared with source water pixels. Rates are playback targets. Sampling verifies motion and frame identity but cannot rule out dropped frames or brief flashes. Each background stack can fall back to the base during a swap.
- For a new design, check `herdr-app check <mod-folder>`, try the live layout, check `herdr-app status`, then sample `herdr-app shot` outside timing runs. The installed `app/gpui-kit.d.ts`, `app/herdr.d.ts` and `app/AGENTS.md` describe the local API.
