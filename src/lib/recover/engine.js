// Coordinator that distributes jobs across a pool of Web Workers and reports
// progress. Stopping (or a found password) terminates all workers immediately.

export class CrackEngine {
  constructor(options = {}) {
    const hc = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4;
    this.numWorkers = options.numWorkers || Math.max(1, hc);
    // Vite 静态分析要求 new Worker(new URL('./worker.js', import.meta.url)) 字面量直接出现，
    // 否则会把 worker 内联成 data URL，里面的相对 import（./oldoffice.js）无法解析而崩溃。
    // 用工厂函数保留该字面量形态，同时允许调用方注入自定义工厂（测试/特殊部署）。
    this._workerFactory = options.workerFactory || (() => new Worker(new URL("./worker.js", import.meta.url), { type: "module" }));
    this.workers = [];
    this.running = false;
    this._finish = null;
  }

  // Start a run. Returns a promise resolving to a result summary object:
  //   { found, totalChecked, elapsed, exhausted?, stopped? }
  run({ verify, jobSource, estimatedTotal, onProgress, onFound }) {
    if (this.running) throw new Error("engine already running");
    this.running = true;

    const iterator = jobSource[Symbol.iterator] ? jobSource[Symbol.iterator]() : jobSource;
    const startTime = (typeof performance !== "undefined" ? performance : Date).now();
    let totalChecked = 0;
    let found = null;
    let active = 0;      // workers currently holding (or about to receive) a job
    let readyCount = 0;
    let lastLabel = "";  // label of the most recently dispatched job (for UI)

    const workers = [];
    for (let i = 0; i < this.numWorkers; i++) {
      workers.push(this._workerFactory());
    }
    this.workers = workers;

    return new Promise((resolve) => {
      const now = () => (typeof performance !== "undefined" ? performance : Date).now();
      const finish = (extra) => {
        if (!this.running) return;
        this.running = false;
        for (const w of workers) w.terminate();
        this.workers = [];
        this._finish = null;
        resolve(Object.assign({ found, totalChecked, elapsed: (now() - startTime) / 1000 }, extra));
      };
      this._finish = () => finish({ stopped: true });

      const assignNext = (w) => {
        if (found || !this.running) return;
        const next = iterator.next();
        if (next.done) {
          active--;
          if (active <= 0) finish({ exhausted: true });
          return;
        }
        if (next.value.label) lastLabel = next.value.label;
        w.postMessage({ cmd: "job", job: next.value });
      };

      for (const w of workers) {
        w.onmessage = (e) => {
          const m = e.data;
          if (m.type === "ready") {
            readyCount++;
            active++;
            assignNext(w);
          } else if (m.type === "progress") {
            totalChecked += m.count;
            onProgress && onProgress({
              totalChecked,
              elapsed: (now() - startTime) / 1000,
              estimatedTotal,
              label: lastLabel,
            });
          } else if (m.type === "result") {
            found = m.password;
            onFound && onFound(m.password);
            finish({ found: m.password });
          } else if (m.type === "done") {
            assignNext(w);
          }
        };
        w.onerror = (err) => {
          // Surface worker errors instead of hanging silently.
          finish({ error: String(err.message || err) });
        };
        w.postMessage({ cmd: "init", verify });
      }
    });
  }

  stop() {
    if (this._finish) this._finish();
    else {
      for (const w of this.workers) w.terminate();
      this.workers = [];
      this.running = false;
    }
  }
}
