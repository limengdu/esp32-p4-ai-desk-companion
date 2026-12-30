"use strict";

class LightShow {
  constructor(buffer, motion) {
    const bytes = new Uint8Array(buffer);
    const header = bytes.indexOf(10);
    this.bank = JSON.parse(new TextDecoder().decode(bytes.subarray(0, header)));
    this.frames = new DataView(buffer, header + 1);
    this.block = this.bank.frames * 24 + this.bank.touch * 36;
    if (this.frames.byteLength !== this.block * (this.bank.colors.length - 1)) {
      throw new Error("Incomplete lighting data");
    }
    this.motion = motion;
    this.body = [];
    this.dots = [];
    this.start = performance.now();
    this.mode = 0;
    this.touched = -Infinity;
    this.next = 0;
    this.timer = 0;
    this.animate = this.animate.bind(this);
    motion.addEventListener("change", () => this.draw());
    document.addEventListener("visibilitychange", () => this.draw());
  }

  strip(host, className) {
    const pixels = [];
    for (let side = 0; side < 2; side++) {
      const row = document.createElement("span");
      row.className = className;
      row.setAttribute("aria-hidden", "true");
      for (let i = 0; i < 6; i++) {
        const light = document.createElement("i");
        row.append(light);
        pixels.push(light);
      }
      host.append(row);
    }
    return pixels;
  }

  mount(host) {
    this.body = this.strip(host, "body-lights");
    this.draw();
  }

  preview(host) {
    this.dots = host ? this.strip(host, "light-row") : [];
    this.draw();
  }

  choose(mode) {
    if (mode !== this.mode) {
      this.mode = mode;
      this.start = performance.now();
      this.touched = -Infinity;
    }
    this.draw();
  }

  touch() {
    this.touched = performance.now();
    this.draw();
  }

  animate(now) {
    this.timer = 0;
    if (now >= this.next) this.draw();
    else this.timer = requestAnimationFrame(this.animate);
  }

  draw() {
    cancelAnimationFrame(this.timer);
    if (document.hidden) return;
    const {frames, period, playlist, show, fade, colors} = this.bank;
    const now = performance.now();
    const still = this.motion.matches;
    const elapsed = still ? 800 : Math.floor(now - this.start);
    const auto = this.mode === colors.length - 1;
    const song = Math.floor(elapsed / show) % playlist.length;
    const mode = auto ? playlist[song] : this.mode;
    const fixed = mode >= 1 && mode <= 3;
    const time = auto ? elapsed % show + fade : elapsed;
    const blend = auto ? Math.max(0, (time - show) / fade) : 0;
    const offset = (m, ms) => m * this.block + (Math.floor(ms / period) % frames) * 24;
    const first = offset(mode, time);
    const next = blend ? offset(playlist[(song + 1) % playlist.length], time - show) : 0;
    const age = fixed ? Infinity : now - this.touched;
    const touch = mode * this.block + frames * 24 + Math.floor((still ? 350 : age) / period) * 36;
    const channel = (at, shift, mask) => (this.frames.getUint16(at, true) >> shift) & mask;
    for (let i = 0; i < 12; i++) {
      const tint = touch + 3 * i;
      const strength = age < 1500 ? this.frames.getUint8(tint + 2) / 255 : 0;
      const component = (shift, mask) => {
        let value = channel(first + i * 2, shift, mask);
        if (blend) value += (channel(next + i * 2, shift, mask) - value) * blend;
        if (strength) value += (channel(tint, shift, mask) - value) * strength;
        return Math.round(255 * Math.round(value) / mask);
      };
      const color = "rgb(" + [component(11,31), component(5,63), component(0,31)].join(",") + ")";
      this.body[i].style.color = color;
      if (this.dots.length) this.dots[i].style.color = color;
    }
    if (still && age < 1500) {
      clearTimeout(this.reset);
      this.reset = setTimeout(() => this.draw(), 1505 - age);
    }
    if (!fixed && !still) {
      this.next = now + period - elapsed % period;
      this.timer = requestAnimationFrame(this.animate);
    }
  }
}
