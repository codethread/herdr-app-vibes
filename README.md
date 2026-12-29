# Herdr app vibes

Experiments for a separate Herdr window. Run the following from this checkout, then choose
**mac-stats** or **Sunset** in Settings. The daily app home stays separate.
Both windows share Herdr Core terminals and spaces.

```nu
mise run start
```

- **mac-stats** adds CPU and memory meters. Press **⌘← / ⌘→** to switch spaces with the [carousel](app/mods/space-carousel).
- **⌘⇧G** toggles the [GPT Live drawer](docs/gpt-live.md) in mac-stats. Voice requires Chatter at `~/dev/chatter`. **Talk** starts a paid call. Hiding the drawer leaves the call running. Use **End** to disconnect.
- Both layouts include [Git Review](#git-review) and [walkthroughs](#code-walkthroughs). Run `hwalk demo` in a local terminal and Cmd-click the link ending in `/zed` to open the guide and source tabs in Zed.
- [Kinetic](motion/README.md) and [Lake at dusk](waves/README.md) run in isolated demos. Use `python3 motion/demo.py` or `python3 waves/demo.py`.
- [UI terminology](NOTES.md), [Git Review illustrated](docs/git-review.html) and the [original review map](docs/herdr-review-map.html) explain the experiments.

## Backgrounds

Sunset animates the lake behind the active tab.
Under **Settings → Look**, adjust **Wallpaper brightness** or set **Water motion**
to Still, Normal (2 fps) or Fast (4 fps).

The [Sunset mod](app/mods/sunset/main.js) plays one vertical PNG sheet of 16
complete frames from the [wave demo](waves/README.md). The layout keeps a still
preview behind the sheet for startup and paused playback.

Use [Daylight](daylight/README.md) to crossfade terminal backgrounds on a timer or at specific times of day.
See [background and mod animation costs](RENDERING.md) for playback options, measured CPU use and sprite sheet examples.

## Setup on macOS

Hub already links `hwalk`. For a standalone setup, make [walkthrough/hwalk.py](walkthrough/hwalk.py) available
as `hwalk` on your PATH, keeping it beside its viewer files. For example, in
Nushell with `~/.local/bin` on PATH, run the following once.

```nu
mkdir ~/.local/bin
ln -s ($env.PWD | path join walkthrough hwalk.py) ~/.local/bin/hwalk
```

Run `mise run check` to check all nine mods. For CLI commands like `herdr-app status`
and the Daylight demo, set `$env.HERDR_APP_HOME = ($env.PWD | path join app)`
in a dedicated Nushell session at this checkout’s root.

- Add personal layouts and mods to [`.gitignore`](.gitignore) with a `!` rule. Herdr lists its bundled files in `app/installed.json`.
- Keep ignored files in any checkout used as an app home. `git clean -fdx` can delete live state.

## Git Review

In the mac-stats layout, click **Review** beside **Files** and **Changes** to
toggle the right panel. **Cmd Shift P → Git Review** and Cmd-clicking a review
link open the same panel. Click the diff to use its keyboard shortcuts.
Switching agent tabs restores each tab’s comparison, file and viewed marks
while the panel is loaded. Layouts without a Review panel use a separate tab.

The file list compares HEAD to the working tree including untracked files.
Choose **Staged**, **Unstaged** or **Last commit** from the comparison menu.
Use the folder button to review another local checkout in place.

| Key | Action |
| --- | --- |
| S | Switch between left/right and top/bottom. Both panes wrap and scroll together. |
| F | Show or hide the changed files. |
| ← / → | Previous or next file. |
| J / K | Next or previous change. |
| V | Toggle viewed in this tab. |
| R | Refresh now. The active review also checks for changes every five seconds. |

Click a line, then **Copy link** to point at it. Cmd-click a link in a Herdr
terminal in the same checkout to open it. The `mac-stats` layout handles
`review.localhost` locally. See [agent links](app/AGENTS.local.md) for the format.

**Review with an agent.** A file link puts **From Claude Code** or the source
program's name beside the diff. Click **Peek** to read the conversation over the
diff. Close it to keep reviewing at the same line. The footer lists the live
source terminal, agents in this folder and their reporting helpers, with
blocked agents first. It shows titles, status, messages and progress when
available. **Go to** switches to a terminal that has its own pane.

An agent can mark a file and line for your attention with `hc label`. The dot
in the file list and tick in the gutter follow its mark. Click the label by
**Peek** to jump there. Live updates leave your selection alone. Shared folders
can contain several agents' edits, so use a commit range for isolated review.

The review is read-only. Syntax colors use lightweight token matching. Herdr
limits command output to 8 MiB per call, including each file's patch.

With Node 24, `mise x -- node --test tests/git-review.test.mjs` runs the
Git, wrapping, activity and link tests. The Git tests use temporary repositories. The mod uses
Herdr's JavaScript runtime and Git.

## Code walkthroughs

In a local Herdr terminal, run `hwalk demo`. Cmd-click a link in the output.
Each viewer gets the same ordered excerpts and reasons. Close the viewer before
trying the next one. **Cmd W closes the whole Herdr tab**, including the agent.

| Viewer | Follow the explanation | Return |
| --- | --- | --- |
| Herdr | **J / K** moves between steps. **Source** or **Enter** opens the current file. | **Esc** returns to the steps. **×** or **Q** closes the walkthrough pane. |
| Neovim | **n / p** moves between steps. **Enter** opens the source at the cursor. | **b** goes back. **q** closes the pane. |
| Zed | The guide opens with source tabs in a new window. Press **⌘⇧V** for preview and click a heading. Long lines in preview scroll horizontally. | Select the preview tab or switch back to Herdr. |

In the mac-stats layout, hover over the book on the right to see this tab’s
walkthroughs, newest first. The drawer appears once the tab has a capture.
Click a title or Cmd-click a Herdr walkthrough link to open it in the same
pane. The blue dot marks the open walkthrough. Each tab keeps its selection,
even when two agents share a checkout. Closing the pane leaves the list available.

Scroll anywhere over a step, including its code, to move through the whole
walkthrough. Steps stack vertically, and highlighted snippets wrap to fit the pane.
Choose **Source** to scroll an entire file and **Esc** to return to the steps.

Select an expression in a snippet and click **Follow up**. The mod copies the
selection and line reference, then focuses the terminal that captured it.
With no selection it copies the reason for that step. Paste with **⌘V**, add
your question and send when ready. The address and creation time identify a
terminal, which may have changed programs since capture. When the terminal is
gone or has no agent status, the pane offers **Copy ref** instead.

### Ask an agent

> Run hwalk --skill. Show me why this changed, from the caller to the decision.
> Give me the Herdr link.

Or create one yourself in this checkout.

```nu
hwalk new "How does Peek open?" "app/mods/git-review/activity-view.js:21-23" "The button passes the chosen address." "app/mods/git-review/main.js:237-239" "Herdr opens that terminal over the diff."
```

Use `hwalk new --open nvim …` to open immediately or `hwalk zed ID` to revisit
an existing capture. Herdr and Neovim split beside the clicked terminal or
the calling agent's pane. A direct launch without a pane creates a new tab.
Zed can launch independently of Herdr.

The [agent guide](walkthrough/guide.md) describes the input. An agent picks
the ranges and writes the reasons. [hwalk](walkthrough/hwalk.py) reads those
lines from the current checkout and saves a private snapshot under
`~/Library/Caches/herdr-walk/ID/`. It holds up to 20 excerpts and 512 KiB
from UTF-8 files up to 8 MiB. Links are local to this Mac and expire if the
cache is removed. There is no web server. The [link handler](app/mods/walkthrough/link.js)
only accepts a capture ID and viewer.

The [native pane](app/mods/walkthrough/main.js) checks the cited lines when
you choose Source, subject to Herdr's 1 MiB file limit. [Neovim](walkthrough/walk.lua)
can follow a uniquely matching moved snippet and labels the new location.
[Zed](walkthrough/zed_view.py) checks on launch and omits links for mismatched
ranges. Reopen the guide after edits to recheck them.

The CLI uses the Mac's Python 3.9+ and Git. Neovim runs without user config
or plugins. Run `mise x -- python3 -B -m unittest discover -s tests` and
`mise x -- node --test tests/walkthrough.test.mjs` for the walkthrough tests.

## Experiments

```nu
git worktree add -b experiment ../herdr-app-vibes-experiment
cd ../herdr-app-vibes-experiment
mise run check
```

The check uses this worktree's `app/`. To preview, run the launch command
above from the worktree. Each window uses its own app files and shares Herdr
Core terminals and spaces. The `hwalk` command follows the copy on PATH.
