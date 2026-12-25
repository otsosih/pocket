// Глаза игры: отдаёт квадрат 320×320 на распознавание и получает рамки людей. Считает в отдельном потоке,
// иначе каждая проверка подвешивала бы картинку на десятки миллисекунд.
export class Eye {
  constructor() { this.busy = 0; this.id = 0; this.ms = 40; this.wait = null; }
  async load(bar) {
    try { await this.thread(bar); } catch {
      this.w?.terminate(); this.w = null; this.find = await (await import("./detector.js")).makeDetector(bar);
    }
  }
  thread(bar) {
    return new Promise((ok, no) => {
      let t; const w = this.w = new Worker(new URL("./eye-worker.js", import.meta.url)), alive = () => { clearTimeout(t); t = setTimeout(() => no("молчит"), 25000); };
      w.onerror = e => { e.preventDefault?.(); clearTimeout(t); no(e); };
      w.onmessage = ({ data: m }) => {
        if (m.id) { if (m.id === this.busy) { this.busy = 0; this.ms += (m.ms - this.ms) * 0.2; this.wait(m.boxes); } return; }
        if (m.p) { alive(); return bar(m.p); }
        clearTimeout(t); m.ok ? ok() : no(m.fail);
      };
      alive(); w.postMessage({});
    });
  }
  // Занят прошлым кадром? Тогда этот пропускаем. Ответ не пришёл за 3 секунды (телефон усыплял вкладку): спрашиваем заново.
  free(now) { return !this.busy || now - this.since > 3000; }
  async look(canvas, now, done) {
    this.busy = ++this.id; this.since = now; this.wait = done; const id = this.id;
    if (!this.w) {
      let b = null; const t0 = performance.now(); try { b = this.find(canvas, now); } catch {}
      this.busy = 0; this.ms += (performance.now() - t0 - this.ms) * 0.2; return done(b);
    }
    let img; try { img = await createImageBitmap(canvas); } catch { img = canvas.getContext("2d").getImageData(0, 0, 320, 320); }
    if (id === this.busy) this.w.postMessage({ id, img, t: now }, img.close ? [img] : [img.data.buffer]);
  }
}
