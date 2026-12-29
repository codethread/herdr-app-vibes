# Kinetic

From the checkout root run `mise x -- python3 motion/demo.py` on macOS with
`herdr-app` and `hc` on PATH. Tested with Herdr 0.1.21. The launcher checks
the mod, starts a temporary core and app home, then removes them on exit.
It starts no agents or shell sessions. Relaunch after editing the source.

## Try it

1. Throw the green spring with Space, choose Loose, then drag across the stage.
2. Drag a coloured header through its neighbours. Press M to change how the
   panels move and S to shuffle them. Compare Slide, Spring and Snap.
3. Click a header or press 1–4 to open or fold a panel. Space triggers the
   selected scene. Switching panels removes the previous animation.
4. Use the arrow in the inspector to tear it off. Drag it by its title,
   change scenes behind it and use the panel icon to dock it again. The
   inspector fits beside the stack or underneath. In small windows I opens
   it as a floating window.
5. Press F to see the native frame monitor. Its readings include the
   monitor's own rendering. R restores the starting state. Esc quits.

## Which layer does what?

| Example | Mechanism |
| --- | --- |
| Elastic | Each ring has a stable ID. Native springs on left and top use progressively different response times. |
| Cascade | A single state change sets 26 heights. A per-bar delay staggers the transitions. |
| Pulse | Native loops run between mirrored positions with a common period. |
| Orbit | Native SVG rotation and a text frame sequence have separate clocks. |
| Stack | Window mouse events track the drag. JavaScript reorders the panels. GPUI animates the new bounds. |
| Inspector | Herdr owns the floating window, dispatches commands and shares the selected settings between copies of the mod. |

[Shapes](mods/kinetic/shapes.js) uses the motion methods on Herdr's bundled
`gpui-kit` elements. [The main view](mods/kinetic/main.js) handles gestures,
panel layout and Herdr commands. [Inspector](mods/kinetic/inspector.js)
shows the parameters used to build the next animation. No JavaScript frame
timer is involved. The generated `app/gpui-kit.d.ts` and `app/herdr.d.ts`
in a running Herdr home describe the installed bindings.

Run `mise x -- python3 -B -m unittest discover -s tests -p test_motion_demo.py`
to check isolation and exercise the handlers with synthetic pointer events.
