# Scrolling over code

Herdr 0.1.21’s native `Editor` captures wheel events to scroll past the last line.
[`snippetView`](./main.js#L30) uses an invisible `Textarea` to measure wrapped code,
then sizes the editor to include that extra space and clips it away. This keeps
syntax highlighting and selection while the whole walkthrough scrolls.

After Herdr upgrades, scroll over a narrow, wrapped snippet. The page should
move immediately and the last line should remain readable.
