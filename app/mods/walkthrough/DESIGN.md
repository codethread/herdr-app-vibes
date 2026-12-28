# Scrolling over code

Herdr 0.1.21’s native `Editor` captures wheel events to scroll past the last line.
[`snippetView`](./main.js) uses an invisible `Textarea` to measure wrapped code,
then sizes the editor to include that extra space and clips it away. This keeps
syntax highlighting and selection while the whole walkthrough scrolls.

After Herdr upgrades, scroll over a narrow, wrapped snippet. The page should
move immediately and the last line should remain readable.

# One viewer per tab

[`tabHistory`](./model.js) matches the captured `herdr.tab` label. Older captures
need a matching terminal ID and creation time. The [drawer](./drawer.js)
watches the cache for new titles. Only an explicit open changes the selection.
Herdr fixes pane props at creation, so `walkthrough.pins` stores the selected
capture ID per tab and the existing viewer reloads it in place.
