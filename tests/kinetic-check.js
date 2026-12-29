// Run inside Herdr's checker with the real mod and synthetic pointer events.
import Kinetic from "./playground.js";

export default class Check extends Kinetic {
  render() {
    this.reset();
    const context = {notify() {}, stop_propagation() {}};
    const down = id => this.grab(id, {position:{y:100}}, context);
    const move = (y, pressed_button) => this.move({position:{y}, pressed_button}, context);
    const verify = (condition, message) => { if (!condition) throw Error(message); };

    down(0);
    move(102, "left");
    this.release(context);
    verify(!this.state.open, "small motions should still click");
    down(1);
    this.release(context);
    verify(this.state.open && this.state.active === 1, "open second panel");

    down(1);
    move(1100, "left");
    this.release(context);
    verify(this.order.join() === "0,2,3,1", "expanded panel reaches the bottom");
    down(3);
    move(-500, "left");
    verify(this.order.join() === "3,0,2,1", "closed panel reaches the top");
    move(55, undefined);
    verify(this.order.join() === "0,2,3,1" && !this.drag, "cancel lost drag");

    this.command("reset", context);
    this.drag = {pull:true, w:300, h:200, r:40, origin:{x:100,y:100}};
    this.move({position:{x:600,y:0}, pressed_button:"left"}, context);
    this.release(context);
    verify(this.point.x === 1 && this.point.y === 0, "spring stays inside its stage");
    for (const [w,h] of [[459,870], [718,870], [1100,720], [1440,870]]) {
      this.width = w;
      this.height = h;
      for (let i=1; i<=4; i++) {
        this.command("scene"+i, context);
        this.command("preset2", context);
        this.command("motion", context);
        super.render();
        this.command("play",context);
        verify(this.state.open && this.state.active === i-1, "scene action");
        if (i > 2) verify(this.state.paused[i-1], "stop continuous animation");
      }
    }
    return super.render();
  }
}
