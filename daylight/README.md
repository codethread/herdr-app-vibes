# Daylight

Daylight crossfades local pictures behind the terminal in a generated copy of `mac-stats`. It uses Python 3 and the macOS Command Line Tools. Swift compiles the Core Graphics and ImageIO renderer on first use.

Start Vibes with `mise run start`. In a second shell at the checkout root, point the commands below at the Vibes window. In Nushell, use `$env.HERDR_APP_HOME = ($env.PWD | path join app)`. In Bash or Zsh, use `export HERDR_APP_HOME="$PWD/app"`.

Try the built-in preview or pass any two picture paths.

```sh
./daylight/daylight.py --demo
./daylight/daylight.py --demo --fade 8s --steps 8 "Morning lake.jpg" evening.png
```

The demo switches to a temporary layout, shows the first picture for a second, plays the fade, holds the last picture for a second, then returns to your previous layout and deletes the preview images. Switching layouts can dismiss overlays. Without paths it uses the Mac Blue and Mac Pink system wallpapers.

## Run a rotation

Rotate a folder hourly with ten intermediate frames over ten minutes.

```sh
./daylight/daylight.py --activate --every 1h --fade 10m --refresh 1m ~/Pictures/Daylight
```

Pass pictures in order and assign a local time to each. Times repeat daily and may cross midnight.

```sh
./daylight/daylight.py --activate --at 06:30,12:00,19:45 --scale 1 --quality 85 dawn.heic day.jpg night.png
```

`--activate` selects Daylight once. Omit it to select **Daylight (generated)** yourself in Herdr’s layout picker. Leave the scheduler running in a terminal. Ctrl+C stops it and retains the current frame. Switch to **mac-stats** to remove the wallpaper.

## Inputs and controls

- **Order** — pass one or more file paths, or one folder. A folder uses case-insensitive filename order. If all picture names are two-digit hours such as `06.jpg` and `18.heic`, Daylight uses the local clock automatically. Pass `--every` to force rotation from launch. A single picture stays in place.
- **Formats** — folders accept JPEG, PNG, HEIC, HEIF, TIFF, WebP, AVIF, BMP and GIF. Decoding depends on macOS ImageIO. Animated files use their first frame.
- **Timing** — durations accept seconds, minutes and hours, such as `30s`, `10m` or `2h`. Bare numbers are seconds. A key time marks the middle of a fade.

| Control | Meaning | Default |
|---|---|---|
| `--every` or `--at` | Time between pictures from launch, or a list of daily times | 1h for untimed pictures |
| `--fade` | Total fade duration, up to the shortest interval. Use `0` for a cut | 10m or half the shortest interval, whichever is shorter |
| `--steps` or `--refresh` | Blend count or maximum time per step. Refresh rounds the count up and spaces the steps evenly | 10 steps |
| `--scale` or `--size` | Pixels per window point, or fixed dimensions such as `1280x800` | 1 pixel per point |
| `--quality` | JPEG quality from 1 to 100 | 82 |
| `--fit` | `cover` crops from the center. `contain` pads to keep the whole picture | cover |
| `--opacity` | Terminal background opacity from 0 to 1. Lower values reveal more of the image | 0.65 |

For noon with the defaults, Daylight generates ten JPEG blends and the final picture in one batch at 11:55. It shows one blend per minute through 12:04, switches to the final image at 12:05 and deletes the blends. Very long sequences render in groups of up to 60 blends. During playback Daylight skips missed steps after sleep or slow renders. Allow about a second per step for Herdr’s layout watcher.

The scheduler checks window size and changes to active files at least once a minute. Restart it after adding, renaming or removing files. It leaves your originals and `layouts/mac-stats.json` untouched. It writes `layouts/daylight.json` and keeps its renderer and current batch in `data/daylight/` under the Herdr app home. These generated files are ignored by Git. Set `HERDR_APP_HOME` to use a different home with the same layout and mods.

## Measured cost

Each batch reports its JPEG size, elapsed time and renderer CPU time. These medians come from nine batches per size on an Apple M4 with the two Mac wallpapers. They exclude initial compilation, Herdr’s own rendering and the scheduler. Disk use varies with the pictures.

| Output pixels | CPU time | Elapsed | JPEGs during fade | Final JPEG |
|---|---:|---:|---:|---:|
| 814 × 623 | 0.098 s | 0.201 s | 697 KiB | 61 KiB |
| 814 × 1250 | 0.136 s | 0.240 s | 1,063 KiB | 94 KiB |
| 1628 × 1246 | 0.196 s | 0.294 s | 1,957 KiB | 173 KiB |

Run the timing and cleanup tests from the checkout with `python3 -m unittest discover -s tests -p 'test_daylight.py'`.
