"""A real terminal with a hidden cursor. This never drives the animation."""
import sys
import time
from pathlib import Path

print("\033[?25l\033[2J\033[H", end="", flush=True)
if sys.argv[1] == "preview":
    print("\033[999;1H\033[1;38;2;145;233;206m❯\033[0m  \033[38;2;223;232;249mherdr  ~/lake\033[0m", end="", flush=True)
while not Path("end").exists():
    time.sleep(.5)
