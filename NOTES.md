# Herdr UI vocabulary

**Space → tab → pane.** A space groups tabs. Each tab contains one or more panes. A pane hosts a terminal or a mod (a custom view).

## Herdr window

```text
┌────────────┬─────────────────────────────────────────────────┐
│ Sidebar    │ Tab 1   [Tab 2]   +            Files  [Changes] │
│            ├────────────────┬───────────────┬────────────────┤
│ Spaces     │ Pane 1         │ Pane 2        │ Right panel    │
├────────────┼────────────────┼───────────────┤                │
│ Agents     │ Terminal       │ Viewer mod    │ Changes        │
│ CPU / RAM  │                │               │ (stack)        │
└────────────┴────────────────┴───────────────┴────────────────┘

Rail + one pane       Panel takes space     Drawer covers pane
┌──┬───────────────┐  ┌──┬────────┬──────┐  ┌──┬───────────────┐
│• │               │  │• │        │      │  │• │       ┌───────┤
│• │     Pane      │  │• │  Pane  │Files │  │• │ Pane  │Drawer │
│• │               │  │• │        │      │  │• │       └───────┤
└──┴───────────────┘  └──┴────────┴──────┘  └──┴───────────────┘
```

| Ask for | Meaning | Herdr term |
| --- | --- | --- |
| Docked sidebar or panel | Takes up space beside the active tab | In [mac-stats](app/layouts/mac-stats.json), `sidebar` and `panel` are both `column` nodes |
| Rail | Narrow, collapsed sidebar | `layout.resize` |
| Stack | Switch between views in one slot, like Files and Changes | `stack` |
| Split pane | Open beside or below a pane in this tab | `pane.split` |
| Floating block | Draggable view over the workspace | `floating` |
| Drawer | Slides over the workspace on hover, like Walkthroughs | `floating` + `peek` |
| Terminal preview | Quick look at a running agent | `terminal.peek` |
| Overlay | Dialog, popup or floating window | `openOverlay()` |
| Toast | Brief notification | `notify()` |

**Layout nodes** · `row` across · `column` down · `block` hosts content · `stack` shows one child

## Inside one mod (GPUI)

```text
┌─ DockArea ─┬──────────────────────────────────┬──────────────┐
│ Left dock  │ [Preview]  Source                │ Right dock   │
│ Outline    │ Document                         │ Inspector    │
│            ├──────────────────────────────────┤              │
│            │ Bottom dock · Diagnostics        │              │
└────────────┴──────────────────────────────────┴──────────────┘
```

| Ask for | Component |
| --- | --- |
| Rearrangeable docks with splits and tab groups | `DockArea`, `dock_area()` |
| Resizable panels with draggable dividers | `h_resizable()`, `v_resizable()`, `resizable_panel()` |
| Local tab strip | `Tabs`, `Tab` |
| Foldable section or group | `Collapsible`, `Accordion` |
| Containers | `div()`, `h_flex()`, `v_flex()` |
| Controls | `Button`, `Checkbox`, `Switch`, `Select`, `Input` |
| Markdown, multiline text or code | `TextView.markdown()`, `Textarea`, `Editor` |
| Lists and tables | `list()`, `uniform_list()`, `v_virtual_list()`, `Table` |
