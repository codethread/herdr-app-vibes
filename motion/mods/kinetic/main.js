import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { fps_monitor } from "gpui-fps";
import { checking, shared, setShared, nextCommand, openOverlay, closeOverlay,
         setWindowTitle, props, run, settings } from "herdr";
import { scenes, ink, box, icon, mono, clamp } from "./shapes.js";
import { white, muted, line, button, center, glyph, label, inspector } from "./inspector.js";

const initial = () => ({
  active: 0, open: true, motion: 0, mode: "dock", presets: [1,1,1,1], paused: [false,false,false,false],
});
const move = {duration: 300, easing: "ease-in-out"};
const styles = ["Slide", "Spring", "Snap"];
function motion(el, property, choice) {
  if (choice === 1) return el.spring(property, {response: 520, damping: .65});
  if (choice === 2) return el;
  return el.transition(property, move);
}
const side = 308, bottom = 204, gap = 9, pad = 16;
const zoom = () => Number(settings().zoom || 1);
const key = "kinetic.controls";
const panelOrder = [0,1,2,3];

function geometry(width, height, state) {
  const wide = width >= 925;
  const tiny = width < 600 || height < (wide ? 570 : 690);
  const dock = state.mode === "dock" && !tiny;
  const w = width - 2*pad - (dock && wide ? side + 14 : 0);
  const h = height - 108 - (dock && !wide ? bottom + 12 : 0);
  const head = Math.round(clamp((h-3*gap)*.145, 48, 78));
  const tall = h - 3*(head + gap);
  const row = id => state.open ? (id === state.active ? tall : head) : (h-3*gap)/4;
  return {wide, tiny, w, h, head, tall, row};
}

function grip() {
  const dots = () => center().gap(4).child(div().size(3.5).bg(ink).rounded_full())
    .child(div().size(3.5).bg(ink).rounded_full());
  return v_flex().gap(4).opacity(.55).child(dots()).child(dots()).child(dots());
}

export default class Kinetic extends View {
  init(_, cx) {
    this.floating = Boolean(props()?.overlay);
    if (this.floating) return;
    this.width = 1100;
    this.height = 720;
    this.reset();
    // The first layout supplies the real size, then the spring unfurls once.
    this.point = {x: .06, y: .52};
    if (checking()) return;
    setWindowTitle("Kinetic · Herdr");
    cx.spawn(async cx => {
      for (;;) this.command(await nextCommand(), cx);
    });
  }

  reset() {
    this.state = initial();
    this.order = panelOrder.slice();
    this.point = {x: .94, y: .52};
    this.flip = false;
    this.drag = null;
  }

  publish(cx) {
    if (this.state.mode === "float") setShared(key, this.state);
    cx.notify();
  }

  command(action, cx) {
    const s = this.state;
    const id = s.active;
    this.drag = null;
    if (action === "inspector" && s.mode !== "float" && geometry(this.width,this.height,s).tiny)
      action = "detach";
    if (action === "reset" || action === "dock" || action === "inspector") {
      if (this.overlay) closeOverlay(this.overlay);
      this.overlay = null;
      if (action === "reset") {
        this.reset();
        this.fps = false;
      } else {
        s.mode = action === "dock" || s.mode === "off" ? "dock" : "off";
      }
    } else if (action === "detach") {
      s.mode = "float";
      this.overlay = openOverlay({mod: "kinetic", kind: "window", key: "controls",
        width: 310, height: 410, frame: "none"});
    } else if (action === "fps") {
      this.fps = !this.fps;
    } else if (action === "motion") {
      s.motion = (s.motion + 1) % styles.length;
    } else if (action === "shuffle") {
      const before = this.order.join();
      do {
        for (let i=3; i>0; i--) {
          const j = Math.floor(Math.random()*(i+1));
          [this.order[i], this.order[j]] = [this.order[j],this.order[i]];
        }
      } while (before === this.order.join());
    } else if (/^scene[1-4]$/.test(action)) {
      s.active = Number(action.slice(-1))-1;
      s.open = s.active !== id || !s.open;
    } else if (action === "play" || /^preset[0-2]$/.test(action)) {
      s.open = true;
      if (action !== "play") s.presets[id] = Number(action.slice(-1));
      if (id === 0) this.point = {x: this.point.x > .5 ? .06 : .94, y: .24 + Math.random()*.52};
      if (id === 1) this.flip = !this.flip;
      if (id >= 2) s.paused[id] = action === "play" && !s.paused[id];
    } else return;
    this.publish(cx);
  }

  // Header clicks expand. A four-pixel drag lifts the same panel out of the stack.
  grab(id, e, cx) {
    cx.stop_propagation();
    const {row} = geometry(this.width, this.height, this.state);
    const index = this.order.indexOf(id);
    const top = this.order.slice(0,index).reduce((y,i) => y+row(i)+gap, 0);
    this.drag = {id, origin: e.position.y, top, y: top, before: this.order.slice(), moving: false};
  }

  pull(e, cx) {
    const {x,y} = e.position;
    const {origin, w, h, r} = this.drag;
    this.point = {x: clamp(((x-origin.x)/zoom()-r)/(w-2*r), 0, 1),
                  y: clamp(((y-origin.y)/zoom()-r)/(h-2*r), 0, 1)};
    cx.notify();
  }

  move(e, cx) {
    const d = this.drag;
    if (!d) return;
    if (e.pressed_button !== "left") {
      if (d.before) this.order = d.before;
      this.drag = null;
      cx.notify();
      return;
    }
    if (d.pull) return this.pull(e,cx);
    const dy = (e.position.y - d.origin)/zoom();
    if (!d.moving && Math.abs(dy) < 4) return;
    d.moving = true;
    const {row, h} = geometry(this.width, this.height, this.state);
    d.y = clamp(d.top+dy, 0, h-row(d.id));
    const others = this.order.filter(i => i !== d.id);
    let at = 0, y = 0;
    while (at < others.length && d.y > y+(row(others[at])+gap)/2) y += row(others[at++])+gap;
    others.splice(at, 0, d.id);
    this.order = others;
    cx.notify();
  }

  release(cx) {
    const d = this.drag;
    this.drag = null;
    if (!d || d.pull) return;
    if (!d.moving) this.command("scene"+(d.id+1),cx);
    else cx.notify();
  }

  stage(i, g) {
    const w = g.w - 80, h = g.tall - g.head - 64;
    if (w < 60 || h < 30) return div();
    const scene = scenes[i], s = this.state;
    return box(40, g.head+8, w, h).id("stage-" + i).cursor_pointer()
      .children(scene.draw(w,h,s.presets[i],this))
      .on_mouse_down("left", (e,cx) => {
        cx.stop_propagation();
        if (i !== 0) return this.command("play",cx);
        const pos = e.local_position;
        if (!pos) return;
        this.drag = {pull:true, w,h, r:Math.min(w/9,h*.245),
          origin:{x:e.position.x-pos.x, y:e.position.y-pos.y}};
        this.pull(e,cx);
      });
  }

  get paused() { return this.state.paused; }

  panel(i, g, top) {
    const scene = scenes[i], s = this.state, open = s.open && s.active === i;
    const lifted = this.drag?.id === i && this.drag.moving;
    const h = g.row(i);
    const head = center().id("head-"+i).h(s.open ? g.head : h).w_full().px(20).gap(g.w < 400 ? 10 : 17)
      .cursor_grab().on_mouse_down("left",(e,cx) => this.grab(i,e,cx))
      .rounded(16).hover(style => style.bg("#ffffff1c"))
      .child(grip()).child(mono("0"+(i+1), 13))
      .child(label(scene.title, g.head >= 60 ? 27 : 22).font_bold())
      .child(div().flex_1())
      .when(g.w >= 515, el => el.child(mono(scene.method,13).opacity(.8)))
      .when(g.w >= 370, el => el.child(icon(scene.mark, 39)))
      .child(center().justify_center().size(30).border(1.5).border_color(ink).rounded_full()
        .child(glyph(open ? "minus" : "plus",17)));
    const panel = box(lifted ? 5 : 0, lifted ? this.drag.y : top, g.w-(lifted ? 10 : 0), h)
      .id("panel-"+i).bg(scene.color).text_color(ink).rounded(16).overflow_hidden()
      .child(head);
    motion(panel, "height", s.motion);
    motion(panel, "width", s.motion);
    if (lifted) panel.cursor_grabbing().shadow_lg().opacity(.94);
    else motion(panel, "top", s.motion);
    if (open) {
      panel.child(this.stage(i,g));
      if (g.tall-g.head > 52) panel.child(center().absolute().left(24).bottom(17).gap(9)
        .child(div().size(7).rounded_full().bg(ink))
        .child(label(scene.hint, 13).font_medium()));
    }
    return panel;
  }

  toolbar(g) {
    const invoke = action => cx => this.command(action, cx);
    const active = this.state.mode === "float" || (this.state.mode === "dock" && !g.tiny);
    return center().h(64).pl(86).pr(pad).gap(10)
      .child(icon("logo", 30).text_color(scenes[this.state.active].color))
      .child(label("Kinetic", 23).font_bold())
      .when(this.width >= 810, el => el.child(mono("HERDR  /  GPUI",11).text_color(muted).ml(6)))
      .child(div().flex_1())
      .when(this.width >= 485, el => el.child(button("motion",invoke("motion")).h(34).px(10).gap(7)
        .tooltip("Change panel motion  M").child(glyph("layers")).child(label(styles[this.state.motion]))))
      .child(button("shuffle", invoke("shuffle")).h(34).px(10).gap(8)
        .tooltip("Shuffle panels  S").child(icon("shuffle",17))
        .when(this.width>=610, el => el.child(label("Shuffle"))))
      .child(button("inspector", invoke("inspector"))
        .h(34).px(12).gap(8).border(1).border_color(line).when(active, b=>b.bg("#303136"))
        .tooltip("Toggle inspector  I").child(glyph("panel-right",17))
        .when(this.width>=520, el => el.child(label("Inspector"))));
  }

  render() {
    if (this.floating) {
      return inspector(shared(key) || initial(), a => run("kinetic."+a), false, true);
    }
    const s = this.state, w = this.width, h = this.height;
    const g = geometry(w,h,s);
    const root = div().relative().size_full().id("root").bg("#111215").text_color(white)
      .overflow_hidden().on_size_change((size,cx) => {
        if (!this.ready) {
          this.ready = true;
          this.point = {x:.94, y:.52};
        }
        this.width = size.width/zoom();
        this.height = size.height/zoom();
        cx.notify();
      }).on_window_mouse_move((e,cx) => this.move(e,cx))
      .on_window_mouse_up("left",(_,cx) => this.release(cx))
      .child(this.toolbar(g));
    const stack = box(pad,64,w-2*pad,h-108);
    let top = 0, lift;
    for (const i of this.order) {
      const row = this.panel(i, g, top);
      if (this.drag?.moving && this.drag.id === i) lift = row;
      else stack.child(row);
      top += g.row(i)+gap;
    }
    if (lift) stack.child(lift);
    root.child(stack);
    const shown = s.mode === "dock" && !g.tiny;
    const drawer = box(g.wide ? (shown ? w-pad-side : w+pad) : pad,
                   g.wide ? 64 : (shown ? h-44-bottom : h+pad),
                   g.wide ? side : w-2*pad, g.wide ? h-108 : bottom)
      .id("inspector")
      .child(inspector(s, a => run("kinetic."+a), !g.wide, false, h >= 790));
    motion(drawer, "top", s.motion);
    motion(drawer, "left", s.motion);
    root.child(drawer);
    const fps = this.fps;
    if (fps) root.child(box(w-208, h-202, 204, 158)
      .child(div().relative().size_full().child(fps_monitor().anchor("bottom_right"))));
    return root.child(center().absolute().bottom(0).left(pad).right(pad).h(44).gap(12).text_color(muted)
      .child(label(w > 390 ? "Drag headers to reorder" : "Drag to reorder",13))
      .when(w>610, el => el.child(mono("·",13)).child(label("1–4  Toggle panels",13)))
      .child(div().flex_1())
      .child(button("fps", cx => this.command("fps",cx)).h(28).px(9).gap(7)
        .tooltip("Toggle native frame monitor  F").child(div().size(7).rounded_full().bg(fps ? scenes[0].color : muted))
        .child(mono("FPS")))
      .when(w>500, el => el.child(button("reset", cx => this.command("reset",cx))
        .h(28).px(8).child(label("Reset",13)).tooltip("Reset  R")))
      .child(mono("ESC  Quit",11)));
  }
}
