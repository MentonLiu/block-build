import * as T from "three";

// A separate perspective camera keeps the original inspection view intact.
export class Flight {
  readonly camera = new T.PerspectiveCamera(70, 1, 0.08, 36000);
  active = false;
  private keys = new Set<string>();
  private speed = 16;
  private last = 0;
  private frame = 0;
  constructor(
    private canvas: HTMLCanvasElement,
    private draw: () => void,
    private exit: () => void,
  ) {
    this.camera.rotation.order = "YXZ";
    let drag: number | undefined,
      lastX = 0,
      lastY = 0;
    canvas.addEventListener("pointerdown", (e) => {
      if (!this.active) return;
      canvas.focus({ preventScroll: true });
      drag = e.pointerId;
      canvas.setPointerCapture(drag);
      lastX = e.clientX;
      lastY = e.clientY;
    });
    canvas.addEventListener("lostpointercapture", () => (drag = undefined));
    canvas.addEventListener("pointermove", (e) => {
      if (!this.active || drag !== e.pointerId) return;
      const angles = this.camera.rotation;
      angles.y -= (e.clientX - lastX) * 0.004;
      angles.x = T.MathUtils.clamp(angles.x - (e.clientY - lastY) * 0.004, -1.56, 1.56);
      lastX = e.clientX;
      lastY = e.clientY;
      this.draw();
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.accelerate(e.deltaY < 0 ? 1.5 : 1 / 1.5);
      },
      { passive: false },
    );
    canvas.tabIndex = -1;
    window.addEventListener("keydown", (e) => {
      if (
        !this.active ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector("dialog[open]") ||
        (e.target as HTMLElement)?.matches?.("textarea,input,select,[contenteditable]")
      )
        return;
      if (e.key === "Escape") {
        this.exit();
        return;
      }
      if (!/^(Key[WASDQE]|Space|ShiftLeft|ShiftRight)$/.test(e.code)) return;
      e.preventDefault();
      this.keys.add(e.code);
      if (!this.frame) {
        this.last = performance.now();
        this.frame = requestAnimationFrame(this.move);
      }
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());
    document.addEventListener("focusin", (e) => {
      if (e.target !== canvas) this.keys.clear();
    });
  }
  private move = (now: number) => {
    this.frame = 0;
    if (!this.active || !this.keys.size) return;
    const down = (key: string) => Number(this.keys.has(key));
    const delta = new T.Vector3(down("KeyD") - down("KeyA"), 0, down("KeyS") - down("KeyW")).applyQuaternion(
      this.camera.quaternion,
    );
    delta.y += Math.max(down("KeyE"), down("Space")) - down("KeyQ");
    const boost = down("ShiftLeft") || down("ShiftRight") ? 6 : 1;
    this.camera.position.addScaledVector(
      delta.normalize(),
      this.speed * boost * Math.min(0.1, Math.max(0, now - this.last) / 1000),
    );
    this.last = now;
    this.draw();
    this.frame = requestAnimationFrame(this.move);
  };
  accelerate(scale: number) {
    this.speed = T.MathUtils.clamp(this.speed * scale, 1, 500);
    this.draw();
  }
  start(position: T.Vector3, target: T.Vector3, speed: number) {
    this.active = true;
    this.speed = speed;
    this.camera.position.copy(position);
    this.camera.lookAt(target);
    this.canvas.focus({ preventScroll: true });
    this.draw();
  }
  stop() {
    this.active = false;
    this.keys.clear();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.draw();
  }
  readout(offsetX = 0, offsetZ = 0) {
    const { x, y, z } = this.camera.position;
    return `X ${Math.floor(x + offsetX)}　Y ${Math.floor(y)}　Z ${Math.floor(z + offsetZ)}　·　${Math.round(this.speed)} 格/秒`;
  }
  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
