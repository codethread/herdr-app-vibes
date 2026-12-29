# Lake at dusk

From the repository root, run `python3 waves/demo.py`. It opens an animated lake behind a full-height terminal at 2 fps. Use **↑ ↓** to change scenes, **← →** to change speed and **Esc** to quit. The terminal displays a sample prompt. It does not accept shell commands.

Requires Python 3.9+, `herdr-app` and `hc` on PATH. The artwork is included. No package installs, agent, or configuration edits are needed. The launcher copies the demo into a temporary app home, starts a separate core, and cleans up on exit. The preferred window is 814 × 623 at zoom 1. Keep that shape for the best alignment.

## Compare a laptop

Keep the demo window visible and the laptop otherwise idle. From the repository root, run one of these commands. The first takes about a minute and the second about three and a half minutes.

```sh
python3 waves/demo.py --bench --fps 2
python3 waves/demo.py --bench --all-rates --csv ~/wave-results.csv
```

The CSV path must be new. The benchmark runs two still baselines, then one eight-second sample per animation and rate. Herdr handles playback. The launcher counts the desktop app's user and system CPU time, with 100% equal to one core. The GPU, compositor and terminal server are outside that measurement. For comparisons, record the power mode, window size, display scale and Herdr version. Rerun noisy results.

| Start with `--mode` | What to look for |
|---|---|
| `under` | Sprite sheet behind a frameless active tab. Experimental focus and window behavior. |
| `sheet` | Native sheet animation in the bottom panel. |
| `gif` | The same panel with GIF playback. |
| `alpha` | Transparent PNGs over a fixed background. |
| `bg` | Complete PNG backgrounds. |
| `static`, `still` | Motionless terminal and panel baselines. |

For example, `python3 waves/demo.py --mode sheet --fps 4` starts at 4 fps. The two PNG stack modes can briefly show the base frame and repeatedly write temporary layout state. Use them for short comparisons.

Tested on macOS with Herdr 0.1.21 and hc 0.1.23. Linux has a /proc sampler but hasn't been tested. The sheet relies on the current renderer’s text measurement. See [the M4 results and implementation notes](RENDERING.md) and [original measurements](native-trials.csv).

## Prompt for an agent on the laptop

> From this checkout, check that python3, herdr-app and hc are available. Run python3 waves/demo.py --bench --all-rates and compare the CPU figures against waves/RENDERING.md. Then launch python3 waves/demo.py and leave the demo open for me. Keep my regular Herdr setup unchanged.
