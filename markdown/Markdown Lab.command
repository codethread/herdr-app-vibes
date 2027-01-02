#!/bin/zsh
# Finder launches Terminal with a smaller PATH than a login shell.
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "${0:A:h:h}" || exit 1
exec mise run markdown "$@"
