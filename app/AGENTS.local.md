# Git Review links

For a review in a Herdr terminal, print a link on its own line for Cmd-click.
The `mac-stats` layout resolves it in the clicked terminal's Git checkout.
Use a repository-relative path, URL-encode each segment and use 1-based lines.

- Working tree including untracked files — `https://review.localhost/`
- Specific change — `https://review.localhost/src/main.ts#L42`
- Removed line — `https://review.localhost/src/main.ts?side=before#L42`
- Staged, unstaged or last commit — `https://review.localhost/?mode=staged` (or `unstaged`, `last`)
- Agent commits — `https://review.localhost/src/main.ts?base=START&head=END#L42`

Replace START and END with the actual commit IDs before and after the work.
Omit `head` to compare the base to the working tree. Only a committed range
isolates the work if there are unrelated local edits.

The link automatically connects the review to its live terminal for Peek.
To flag a decision, set one optional mark from that terminal. Use the current
repository-relative path and a one-based line. An example in Nushell follows.

```nu
hc label $env.HC_TERMINAL_ID "review.task=Include new files by default?" "review.file=src/main.ts" "review.line=42"
```

Replace the mark when the question changes. Clear it when resolved with
`hc label $env.HC_TERMINAL_ID "review.task=" "review.file=" "review.line="`.
In Bash or Zsh use `"$HC_TERMINAL_ID"` for the terminal address.

# Code walkthroughs

For “show me”, “talk me through this” or “why”, use `hwalk --skill` in the
local agent terminal. It explains how to pair exact ranges with reasons and
print a Cmd-click link for Herdr, Neovim or Zed. Try `hwalk demo` to compare.
