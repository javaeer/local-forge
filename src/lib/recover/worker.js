// Cracking worker (module Web Worker). Receives the encryption parameters once,
// then processes jobs handed to it by the coordinator, reporting progress and
// any found password. Stopping is handled by the coordinator via terminate().

import { makeVerifier } from "./oldoffice.js";
import { runJob } from "./search.js";

let verifyFn = () => false;

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.cmd === "init") {
    // `verify` carries every parameter the scheme needs (from detect()).
    verifyFn = makeVerifier(msg.verify || {});
    self.postMessage({ type: "ready" });
    return;
  }
  if (msg.cmd === "job") {
    const job = msg.job;
    const found = runJob(job, verifyFn, (count) => self.postMessage({ type: "progress", count }));
    if (found !== null) self.postMessage({ type: "result", password: found, jobId: job.id });
    else self.postMessage({ type: "done", jobId: job.id });
  }
};
