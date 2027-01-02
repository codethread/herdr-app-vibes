# Herdr app vibes

Twelve experiments for Herdr on macOS. Review a patch alongside the
agent that wrote it, follow the same code walkthrough in three viewers, or
see how a moving lake looks behind a terminal.

With `mise`, `herdr-app`, `hc` and `nu` on your PATH, run this from the
checkout. In the new window, choose **mac-stats** in Settings.

```nu
mise run start
```

Vibes keeps its layouts and settings in [app/](app/). **Both windows share
Herdr Core spaces and terminals.** Closing a tab affects both windows.

[Markdown lab](#markdown-lab) · [Mac stats](#mac-stats) · [Space carousel](#space-carousel) · [GPT Live](#gpt-live) · [Git Review](#git-review)<br>
[Herdr](#herdr-walkthrough) · [Neovim](#neovim-walkthrough) · [Zed](#zed-launcher)<br>
[Sunset](#sunset) · [Daylight](#daylight) · [Kinetic](#kinetic) · [Lake at dusk](#lake-at-dusk)

## Workspace

### Markdown lab

Run `mise run markdown` for a separate Core and two live Neovim editors.
Press **⌘2**, edit a heading, then **⌘⇧V** to read the unsaved buffer.
Compare the fixed stack and native panes with **⌘1** and **⌘3**.
[Try the three views](markdown/README.md).

### Mac stats

The meters at the foot of the sidebar show CPU and memory use on **this Mac**,
even when the active space is remote. The [mod](app/mods/mac-stats) uses
Nushell to refresh the readings every five seconds. Narrow the sidebar to see the compact meters.

![CPU and memory meters below the spaces and agents in the Herdr sidebar](docs/screenshots/mac-stats.png)

### Space carousel

With two or more spaces open in **mac-stats**, press **⌘←** or **⌘→**.
The [carousel](app/mods/space-carousel) shows the active tab in each space
as you move. Keep pressing to wrap around, then stop to let the cards fade.

![Floating cards show neighbouring spaces, with the selected space highlighted above the position dots](docs/screenshots/space-carousel.png)

### GPT Live

Press **⌘⇧G** in **mac-stats** to open the [voice drawer](docs/gpt-live.md).
Follow the transcript while you work, ask about the focused agent, or review a
proposed agent launch. The screenshot uses a simulated call.

![GPT Live drawer showing the conversation and call controls](docs/screenshots/gpt-live.png)

The drawer requires the separate private Chatter service at `~/dev/chatter`.
**Talk** starts a paid call with access to local agents. Hiding the drawer
leaves the call running. Click the indicator above the CPU meter to return,
then choose **End** to disconnect.

For a demo without Chatter, run `python3 tests/gpt-live-scroll.py` from the
checkout root. It plays a scripted call in a temporary Herdr window, checks
scrolling and agent approvals, then closes. It uses no microphone or API key.

### Git Review

In a Git checkout, click **Review** beside **Files** and **Changes** in
**mac-stats** or **Sunset**. Choose **Last commit** to see a diff even in a
clean checkout. Click a changed line and choose **Copy link**. Cmd-click the
link in a terminal in the same checkout to jump back to that line.

![Git Review showing the changed files and the before and after versions of a patch](docs/screenshots/git-review.png)

<details>
<summary>Review shortcuts, agent links and Peek</summary>

Open **Git Review** from **⌘⇧P** or a [review link](app/AGENTS.local.md).
Layouts without a panel open a separate tab. While the panel is loaded,
each tab remembers its comparison, file and viewed marks.

The default comparison includes untracked files. Switch to **Staged**,
**Unstaged** or **Last commit**, or use the folder button to review another
local checkout. Use a commit range to isolate work in a shared checkout.

| Key in the diff | Action |
| --- | --- |
| S | Switch between side-by-side and stacked views. Both sides wrap and scroll together. |
| F | Toggle the file list. |
| ← / → | Previous or next file. |
| J / K | Next or previous change. |
| V | Toggle the viewed mark for this file. |
| R | Refresh now. The active review also checks every five seconds. |

A review link records the source terminal. Choose **Peek** to read the
conversation over the diff, then close it to return to the same line.
The footer shows agents and helpers in this folder, with blocked agents
first. **Go to** switches to a terminal with its own pane.

An agent can [mark a file and line](app/AGENTS.local.md) with `hc label`.
Look for a dot in the file list and a tick in the gutter. Click the label
beside **Peek** to jump there.

The [reviewer](app/mods/git-review) is read-only. Syntax colours use token
matching. Herdr limits each command’s output to 8 MiB, including file patches.

[Illustrated review](docs/git-review.html) · [Original review map](docs/herdr-review-map.html)

</details>

## Code walkthroughs

Run `hwalk demo` in a local Herdr terminal. The demo traces a review link
from the click to **Peek**. Cmd-click one of the three links it prints to
see the same excerpts and explanations in a different viewer.
[Set up hwalk](#setup-on-macos) if the command is missing.

### Herdr walkthrough

Cmd-click the link ending in `/herdr`. Press **J / K** to step through the
[walkthrough](app/mods/walkthrough), **Enter** to read the source and **Esc**
to return. Hover over the book on the right to revisit this tab’s captures.

![Herdr’s walkthrough tab showing the first two annotated steps from the Peek demo](docs/screenshots/walkthrough.png)

Select an expression and click **Follow up** to copy it with a line reference
and focus the originating agent. Paste with **⌘V** and add your question.
Use **Q** to close just the walkthrough. **⌘W closes the whole tab.**

### Neovim walkthrough

Cmd-click the `/nvim` link for a read-only split. Use **n / p** to move
between steps, **Enter** to open the source, **b** to return and **q** to
close. The [viewer](walkthrough/walk.lua) runs without your plugins and
can locate a moved snippet when there’s exactly one match.

![Neovim showing a numbered walkthrough with source excerpts and navigation keys](docs/screenshots/neovim.png)

### Zed launcher

Cmd-click the last link, ending in `/zed`. The [launcher](walkthrough/zed_view.py) opens
a Markdown guide and source tabs in a new Zed window. Press **⌘⇧V** if
needed to preview the guide, then click a heading to jump to the cited line.
If the code changed, the guide keeps the excerpt and omits the stale link.
Run `hwalk demo zed` to open the example directly.

![The hwalk demo output in Herdr, with the Cmd-click link for Zed on the last line](docs/screenshots/zed.png)

<details>
<summary>Capture your own walkthrough or ask an agent</summary>

> Run hwalk --skill. Show me why this changed, from the caller to the decision.
> Give me the Herdr link.

Or run this example from the repository root.

```nu
hwalk new "How does Peek open?" "app/mods/git-review/activity-view.js:21-23" "The button passes the chosen address." "app/mods/git-review/main.js:237-239" "Herdr opens that terminal over the diff."
```

The [agent guide](walkthrough/guide.md) covers choosing ranges and explaining
each step. Use `hwalk new --open nvim …` for an immediate split or
`hwalk zed ID` to revisit a capture. Without a source pane, Herdr and Neovim
open in a new tab. Zed can launch independently.

[hwalk](walkthrough/hwalk.py) saves up to 20 excerpts and 512 KiB per
capture under `~/Library/Caches/herdr-walk/ID/`. It reads UTF-8 files up to
8 MiB. The [link handler](app/mods/walkthrough/link.js) accepts a capture
ID and viewer. The links work only on the Mac that made them and expire
when the cache is removed. Herdr checks the cited lines when you choose
**Source**, subject to its 1 MiB file limit. Zed checks them on launch.

</details>

## Backgrounds

### Sunset

Choose **Sunset** in Settings. The [layout](app/layouts/sunset.json) plays
16 frames of reflected light behind the active terminal. Under **Settings → Look**, adjust **Wallpaper brightness** and compare **Still**, **Normal**
(2 fps) and **Fast** (4 fps) under **Water motion**.

![Sunset layout with lake reflections visible through the terminal](docs/screenshots/sunset.png)

### Daylight

[Daylight](daylight/README.md) fades between local pictures on a schedule.
With Vibes open, run this preview in a second Nushell session at the checkout
root. It builds the renderer with the macOS Command Line Tools, switches to
a temporary layout and restores your previous layout after the fade.

```nu
with-env { HERDR_APP_HOME: ($env.PWD | path join app) } {
  python3 daylight/daylight.py --demo
}
```

![Daylight blending two wallpapers behind a terminal](docs/screenshots/daylight.png)

## Motion demos

These demos each start a temporary app home and a separate Herdr Core.
Run them from the checkout root. **Esc** closes either demo.

### Kinetic

Run `python3 motion/demo.py`. Drag a coloured header past another panel,
then press **M** to compare Slide, Spring and Snap. Press **Space** to
trigger the selected animation. The [inspector](motion/README.md) shows the
settings for the next run.

![Kinetic’s coloured motion panels and animation inspector](docs/screenshots/kinetic.png)

### Lake at dusk

Run `python3 waves/demo.py` to compare ways of rendering the lake used in
[Sunset](#sunset). **↑ / ↓** change scenes and **← / →** change the playback
speed. The prompt is a sample. Use `python3 waves/demo.py --bench` to
[measure CPU use](waves/README.md) against still backgrounds.

![Lake at dusk demo with a sample terminal prompt over the water](docs/screenshots/waves.png)

## Setup on macOS

Hub already links `hwalk`. For a standalone setup, put `~/.local/bin` on
your PATH and run this once in Nushell from the checkout root.

```nu
mkdir ~/.local/bin
ln -s ($env.PWD | path join walkthrough hwalk.py) ~/.local/bin/hwalk
```

Walkthroughs need Python 3.9+ and Git. Install `nvim` or the `zed` CLI
for their respective viewers. To target Vibes with `herdr-app status` and
other CLI commands, set `$env.HERDR_APP_HOME = ($env.PWD | path join app)`
in a dedicated Nushell session at the checkout root.

## Working on experiments

Try a change in its own worktree. The [mise tasks](mise.toml) use that
worktree’s `app/`. The `hwalk` command follows the copy on your PATH.

```nu
git worktree add -b experiment ../herdr-app-vibes-experiment
cd ../herdr-app-vibes-experiment
mise run check
mise run start
```

`mise run check` loads all eleven mods. Run the JavaScript and Python suites
from the checkout root.

```nu
mise x -- node --test tests/*.test.mjs
mise x -- python3 -B -m unittest discover -s tests
```

Add personal layouts and mods to [`.gitignore`](.gitignore) with a `!` rule.
Herdr lists its bundled files in `app/installed.json`. Keep ignored files in
any active app home. **`git clean -fdx` can delete live state.**

[UI terminology](NOTES.md) · [Animation costs](RENDERING.md) · [Lake benchmark results](waves/RENDERING.md)
