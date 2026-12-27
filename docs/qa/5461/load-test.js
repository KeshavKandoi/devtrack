import http from "k6/http";
import { check, sleep } from "k6";

/**
 * Local loopback-only k6 harness for DevTrack issue #5461.
 *
 * Usage (requires an isolated local QA server exposing POST /?id=<0..9>):
 *   k6 run -e URL=http://127.0.0.1:PORT -e VUS=5 -e DURATION=4s docs/qa/5461/load-test.js
 *
 * Optional presets via -e PRESET=<smoke|normal|load|stress|peak|spike|recovery|soak|post>
 */
const targetUrl = __ENV.URL || "";
if (!/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(targetUrl)) {
  throw new Error(
    "Local loopback URL required (e.g., -e URL=http://127.0.0.1:3456)"
  );
}

const presets = {
  smoke: { vus: 1, duration: "1s" },
  normal: { vus: 5, duration: "4s" },
  load: { vus: 10, duration: "4s" },
  stress: { vus: 25, duration: "4s" },
  peak: { vus: 50, duration: "3s" },
  spike: { vus: 100, duration: "3s" },
  recovery: { vus: 1, duration: "2s" },
  soak: { vus: 5, duration: "40s" },
  post: { vus: 1, duration: "3s" },
};

const selected = presets[__ENV.PRESET || ""] || { vus: 5, duration: "4s" };

export const options = {
  vus: __ENV.VUS ? Number(__ENV.VUS) : selected.vus,
  duration: __ENV.DURATION || selected.duration,
  thresholds: {
    http_req_failed: ["rate==0"],
    checks: ["rate==1"],
  },
};

export default function () {
  const id = String((__VU * 3 + __ITER) % 10);
  const res = http.post(`${targetUrl}/?id=${id}`, "{}", { timeout: "5s" });
  check(res, {
    "isolated valid resume": (r) => {
      try {
        const body = r.json();
        return (
          r.status === 200 &&
          body.id === id &&
          body.kept === true &&
          !body.wrong &&
          !body.leak &&
          body.emitted === 1 &&
          body.rendered === true &&
          !body.invalid &&
          !body.mdWrong
        );
      } catch {
        return false;
      }
    },
  });
  sleep(0.035);
}
