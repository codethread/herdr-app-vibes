# Herdr

`~/.config/herdr-app` links to `~/dev/herdr/app`. Edits there are live.
Run `mise run check` to check the Mac stats mod and `herdr-app status` to inspect the running window.

- Add personal layouts and mods to [`.gitignore`](.gitignore) with a `!` rule. Herdr lists its bundled files in `app/installed.json`.
- Keep ignored files in the main checkout. `git clean -fdx` can delete live state.
- On a fresh Mac, clone here and run `mise trust` and `mise dot apply ~/.config/herdr-app` before first launch. Select `mac-stats` in Herdr.

## Experiments

```nu
git worktree add -b experiment ../herdr-experiment
cd ../herdr-experiment
mise run check
```

The check uses this worktree's `app/`. The live link stays on the main checkout.
For a preview, launch Herdr from the worktree in Nushell and select `mac-stats`.
The windows have separate app files and share Herdr Core terminals and spaces.

```nu
with-env {HERDR_APP_HOME: ($env.PWD | path join app)} { herdr-app }
```
