Use hwalk to explain a change, a call chain or a decision in a local Herdr terminal.
Read the files first. Choose short, exact ranges in reading order. Explain why each
step matters and how it leads to the next. Include the line that makes the decision
as well as where the result is used. One range is enough for a small question.

    hwalk new "Why keep the terminal ID?" "src/click.ts:12-16" "The click identifies the terminal." "src/peek.ts:23" "This ID takes us back to that conversation."

Replace the example with real paths relative to the Git root (or current directory
outside Git). Use 1-based inclusive lines and quote each argument. Repeat paths if
needed. Only include code the user should see. Snapshots stay in the Mac's cache.
New captures appear in this tab’s walkthrough drawer without changing the open
step. Clicking a native link reuses the tab’s walkthrough pane.
Print the returned URL on its own line for Cmd-click. Pick /herdr for a native pane,
/nvim for a Neovim split or /zed for Zed. If asked to open immediately, use
hwalk new --open herdr ... or hwalk herdr ID (substitute nvim or zed as needed).
