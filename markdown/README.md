# Markdown lab

Double-click **Markdown Lab.command** in Finder or run `mise run markdown`
from the Vibes worktree. On macOS this uses Herdr App, Herdr Core, Neovim,
Nushell and Python 3. The left side is a working Nushell prompt in the
position an agent would occupy. The demo starts no agent.

**Try ⌘2 first.** Click either Neovim, change a heading and press Esc.
Press **⌘⇧V** without saving. Drag the divider, then press the same
shortcut to resume in the resized editor. Open both previews and click
**Edit** on just one. Each page shows its source terminal ID. The toolbar
also has a button for each editor.

| Key | How it works | What to try |
| --- | --- | --- |
| ⌘1 | One fixed layout stack | Toggle it even while typing in the left shell. |
| ⌘2 | One layout stack per Neovim terminal | Leave one page open while editing another. |
| ⌘3 | A temporary pair around an existing pane in the tab | With both sources visible, swap them with ⌘⇧S. Preview the moved editor and resize either divider. |

The first two modes share the first editor's stack and divider. Native
panes use their own divider sizes. All three reuse the same processes.
The native version writes a versioned copy of the **demo** tab tree through
Herdr Core. Herdr can take about half a second to show a change. That
path is experimental. It depends on the app's internal document format.

Run `mise run markdown --same-file` to open two copies of the same file.
Give them different unsaved headings to see which one each preview uses.
The reader takes a snapshot from the editor's private Neovim socket on
each reveal. It checks the terminal ID before displaying it. Snapshots
are kept in the temporary app home.

**⌘Q closes the entire demo.** Its Core, edits to the sample files and
preview snapshots are disposable. Use sample files only.

`mise run markdown --check` checks both mods and exercises two Neovim
instances, resizing, stale writes and restoration in a separate Core
without creating a desktop window.
