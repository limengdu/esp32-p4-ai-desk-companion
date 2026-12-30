"use strict";

class WorkDisplay {
  constructor(words, simulated = false) {
    this.words = words;
    this.simulated = simulated;
    this.visible = false;
    this.page = 0;
    this.detail = null;
    this.tasks = [];
    this.count = 4;
    this.revision = 0;
    let saved = 80;
    try {
      const value = Number(localStorage.getItem("tuantuan.volume"));
      if (Number.isInteger(value) && value && Math.abs(value) <= 100) saved = value;
    } catch {}
    this.volume = Math.abs(saved);
    this.muted = saved < 0;
    this.started = Date.now();
    this.stale = false;
    this.received = Date.now();
    this.returnTimer = 0;
    this.sounds = {};
  }

  play(state) {
    if (this.muted || !this.sounds[state]) return;
    for (const sound of Object.values(this.sounds)) sound.pause();
    const sound = this.sounds[state];
    sound.volume = this.volume / 100;
    sound.currentTime = 0;
    sound.play().catch(() => say(this.words.audioError));
  }

  adjust(percent, preview = false) {
    this.muted = percent === 0;
    if (percent) this.volume = percent;
    try {
      localStorage.setItem("tuantuan.volume", String(this.muted ? -this.volume : this.volume));
    } catch {}
    if (this.muted) {
      for (const sound of Object.values(this.sounds)) sound.pause();
    } else if (preview) this.play("finished");
  }

  setup() {
    for (const state of ["waiting","failed","finished"]) {
      const sound = new Audio("sounds/" + state + ".wav");
      sound.preload = this.simulated ? "auto" : "none";
      this.sounds[state] = sound;
    }
    if (this.simulated) {
      const w = this.words;
      document.body.classList.add("work-preview");
      document.querySelector(".intro h1").textContent = w.title;
      document.querySelector(".intro p").textContent = w.intro;
      const controls = document.querySelector(".controls");
      for (const el of controls.querySelectorAll(".actions,.settings")) el.hidden = true;
      const lab = node("div", "work-lab");
      const scenarios = node("div", "work-actions");
      for (const state of ["run","waiting","failed","finished"]) {
        const play = button("work-action", w[state], () => this.simulate(state));
        play.dataset.state = state;
        play.append(graphic(state === "run" ? "running" : state === "finished" ? "done" : state), w[state]);
        scenarios.append(play);
      }
      const sizes = node("div", "modes");
      for (const count of [1,2,4,6]) {
        const option = button("", count + w.size, () => {
          this.count = count;
          this.simulate("run");
        });
        option.textContent = count + " " + w.size;
        option.dataset.size = count;
        sizes.append(option);
      }
      lab.append(node("h2","section-label",w.scenarios), scenarios, node("p","work-hint",w.hint),
        node("h2","section-label",w.count), sizes);
      controls.insertBefore(lab, byId("feedback"));
      this.simulate("waiting", true);
    } else this.refresh();
    window.setInterval(() => this.tick(), 1000);
  }

  async refresh() {
    try {
      const response = await fetch("/api/work", {signal:AbortSignal.timeout(4500)});
      if (!response.ok) throw new Error("Work feed unavailable");
      const data = await response.json();
      if (!Array.isArray(data.tasks) || !Array.isArray(data.unavailable)) throw new Error("Invalid work data");
      if (this.tasks.some(t => data.unavailable.includes(t.icon))) throw new Error("Incomplete work data");
      this.received = Date.now();
      this.stale = false;
      if (mode === "live") this.update(data.tasks);
    } catch {
      if (this.visible && Date.now() - this.received > 10000) {
        this.stale = true;
        if (Date.now() - this.received > 45000 && !this.detail) this.restore();
        else this.repaint();
      }
    } finally {
      window.setTimeout(() => this.refresh(), 3000);
    }
  }

  update(tasks) {
    const active = tasks.some(t => ["waiting","running"].includes(t.state));
    const failed = tasks.some(t => t.state === "failed" && this.receivedIds && !this.receivedIds.has(t.id));
    this.receivedIds = new Set(tasks.map(t => t.id));
    if (!active && !this.visible && !failed) return;
    if (active) {
      clearTimeout(this.returnTimer);
      this.returnTimer = 0;
      if (!this.visible) this.page = 0;
      this.visible = true;
    } else if (!this.returnTimer) {
      this.returnTimer = window.setTimeout(() => this.restore(), 3000);
    }
    this.started = Date.now();
    if (tasks.length) this.tasks = tasks;
    this.page = Math.min(this.page, Math.max(0, Math.ceil(this.tasks.length / 4) - 1));
    if (this.detail && !this.tasks.some(t => t.id === this.detail)) this.detail = null;
    this.repaint();
  }

  restore() {
    clearTimeout(this.returnTimer);
    this.returnTimer = 0;
    this.visible = false;
    this.tasks = [];
    this.detail = null;
    this.page = 0;
    this.repaint();
    if (this.simulated) say(this.words.reset);
  }

  simulate(scene, initial = false) {
    endPet(false);
    drawer = "";
    selected = null;
    this.detail = null;
    this.page = 0;
    this.scene = scene;
    this.step = 0;
    const now = Math.floor(Date.now() / 1000);
    const tasks = this.words.tasks.slice(0,this.count).map((spec,index) => {
      let state = "running";
      if (scene === "finished" || (index === 3 && this.count === 4 && scene !== "run")) state = "done";
      else if (scene === "waiting" && index === Math.min(1,this.count-1)) state = "waiting";
      else if (scene === "failed" && index === Math.min(2,this.count-1)) state = "failed";
      const sample = state === "waiting" ? this.words.tasks[1] : state === "failed" ? this.words.tasks[2] : spec;
      const lines = state === "done" ? spec.finished : sample[state] || spec.updates[0];
      return {...spec, state, lines, events:[...spec.history,...lines].map((line,i) => [now - (5-i)*16,line])};
    });
    for (const el of document.querySelectorAll(".work-action")) el.setAttribute("aria-pressed", el.dataset.state === scene);
    for (const el of document.querySelectorAll("[data-size]")) el.setAttribute("aria-pressed", Number(el.dataset.size) === this.count);
    this.visible = true;
    clearTimeout(this.returnTimer);
    this.returnTimer = 0;
    this.update(tasks);
    if (!initial) this.play(scene);
    if (scene === "finished") say(this.words.returning);
  }

  time(task) {
    const live = !this.stale && ["waiting","running"].includes(task.state);
    const secs = task.seconds + (live ? Math.floor((Date.now() - this.started) / 1000) : 0);
    const fields = [Math.floor(secs / 60) % 60,secs % 60];
    if (secs >= 3600) fields.unshift(Math.floor(secs / 3600));
    return fields.map(n => String(n).padStart(2,"0")).join(":");
  }

  tick() {
    if (!this.visible || drawer || document.hidden) return;
    if (this.simulated && !this.returnTimer && this.step < 3 && Date.now() - this.started >= (this.step+1)*7800) {
      this.step++;
      for (const task of this.tasks) {
        if (task.state !== "running" || this.step >= task.updates.length) continue;
        task.lines = task.updates[this.step];
        task.events.push([Math.floor(Date.now()/1000),task.lines[1]]);
      }
      this.repaint();
    }
    for (const el of content.querySelectorAll("[data-duration]")) {
      const item = this.tasks.find(task => task.id === el.dataset.duration);
      if (item) el.textContent = this.time(item);
    }
  }

  repaint() {
    this.revision++;
    paint();
  }

  turn(delta) {
    const pages = Math.ceil(this.tasks.length/4);
    if (pages < 2) return;
    this.page = (this.page + delta + pages) % pages;
    this.repaint();
  }

  closeDetail() {
    const old = this.detail;
    this.detail = null;
    this.repaint();
    content.scrollTop = 0;
    content.querySelector('[data-id="' + old + '"]')?.focus({preventScroll:true});
  }

  footer(task) {
    const line = node("div","work-footer");
    const status = node("strong","work-state");
    status.append(graphic(["stopped","unknown"].includes(task.state) ? "clock" : task.state), this.words[task.state]);
    const time = node("time","",this.time(task));
    time.dataset.duration = task.id;
    line.append(status,time);
    return line;
  }

  trail(task, limit) {
    const list = node("ol","work-trail");
    for (const [ts,line] of task.events.slice(-limit).reverse()) {
      const row = node("li");
      row.append(node("time","",timeOnly.format(new Date(ts*1000))), node("span","ticker",line));
      list.append(row);
    }
    return list;
  }

  render(title) {
    const w = this.words;
    const item = this.tasks.find(t => t.id === this.detail);
    if (item) {
      title.replaceChildren(detailHeader(item.agent,item.icon,item.project));
      const details = node("article","task-details");
      details.dataset.state = item.state;
      details.append(this.footer(item),node("h2","",w.steps),this.trail(item,6));
      if (["waiting","failed"].includes(item.state)) {
        details.append(node("p","work-advice",item.state==="waiting"?w.continue:w.check));
      }
      content.replaceChildren(details);
      return;
    }
    const bar = topBar(current());
    bar.querySelector("h1").textContent = w.title;
    const pages = Math.ceil(this.tasks.length / 4);
    const caption = this.stale ? w.offline : pages>1 ? (this.page+1)+" / "+pages : this.tasks.length+" "+w.total;
    const summary = pages>1 ? button("work-count",w.page,()=>this.turn(1)) : node("span","work-count");
    summary.textContent = caption;
    const sound = button("work-sound",this.muted?w.soundOn:w.soundOff,()=>{
      this.adjust(this.muted ? this.volume : 0);
      this.repaint();
      say(this.muted?w.soundMuted:w.soundEnabled);
      title.querySelector(".work-sound")?.focus({preventScroll:true});
    });
    sound.setAttribute("aria-pressed",!this.muted);
    sound.append(graphic(this.muted?"silent":"speaker"));
    bar.querySelector(".status").replaceWith(summary,sound);
    title.replaceChildren(bar);
    const grid = node("div","grid work-grid");
    const items = this.tasks.slice(this.page*4,this.page*4+4);
    grid.dataset.count = items.length;
    for (const task of items) {
      const tile = button("work-tile", [task.agent,task.project,...task.lines,w[task.state]].join(" "),()=>{
        this.detail = task.id;
        this.repaint();
        content.scrollTop = 0;
        byId("screen-back").focus({preventScroll:true});
      });
      tile.dataset.id = task.id;
      tile.dataset.state = task.state;
      const brand = node("h2","brand");
      brand.append(graphic(task.icon),task.agent);
      tile.append(brand,node("div","work-project ticker",task.project||w.single));
      const lines = node("div","work-copy");
      for (const line of task.lines) lines.append(node("div","ticker",line));
      tile.append(lines,this.footer(task));
      if (items.length===1) tile.append(this.trail({...task, events:task.events.slice(0,-2)},3));
      grid.append(tile);
    }
    content.replaceChildren(grid);
  }
}
