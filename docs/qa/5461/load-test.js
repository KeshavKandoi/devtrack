import http from "k6/http";
import { check, sleep } from "k6";

/**
 * Local loopback-only k6 harness for DevTrack issue #5461.
 *
 * Fixed-concurrency mode:
 *   k6 run -e URL=http://127.0.0.1:PORT -e VUS=200 -e DURATION=4s docs/qa/5461/load-test.js
 *
 * Constant arrival-rate mode:
 *   k6 run -e URL=http://127.0.0.1:PORT -e RATE=15000 -e DURATION=4s docs/qa/5461/load-test.js
 *
 * Optional preset via -e PRESET=<smoke|normal|load|stress|peak|spike|recovery|soak|post>
 * Optional think time via -e SLEEP_MS=0 (default: 35 for presets, 0 when RATE is set)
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
const duration = __ENV.DURATION || selected.duration;
const rate = __ENV.RATE ? Number(__ENV.RATE) : 0;
const items = Number(__ENV.ITEMS || "10");
const sleepSec =
  __ENV.SLEEP_MS !== undefined
    ? Number(__ENV.SLEEP_MS) / 1000
    : rate > 0
      ? 0
      : 0.035;

export const options =
  rate > 0
    ? {
        scenarios: {
          arrival: {
            executor: "constant-arrival-rate",
            rate,
            timeUnit: "1s",
            duration,
            preAllocatedVUs: Number(__ENV.PRE_VUS || "200"),
            maxVUs: Number(__ENV.MAX_VUS || "600"),
          },
        },
        thresholds: {
          http_req_failed: ["rate==0"],
        },
      }
    : {
        vus: __ENV.VUS ? Number(__ENV.VUS) : selected.vus,
        duration,
        thresholds: {
          http_req_failed: ["rate==0"],
        },
      };

export default function () {
  const id = ((__VU * 2654435761 + __ITER * 1013904223) >>> 0) % items;
  const res = http.post(`${targetUrl}/?id=${id}`, "{}", { timeout: "10s" });
  check(res, {
    "http 200": (r) => r.status === 200,
    "isolated valid response": (r) => {
      try {
        const body = r.json();
        return (
          r.status === 200 &&
          (body.id === String(id) || body.i === id) &&
          (body.exact === true ||
            (body.kept === true &&
              !body.wrong &&
              !body.leak &&
              body.emitted === 1 &&
              body.rendered === true &&
              !body.invalid &&
              !body.mdWrong))
        );
      } catch {
        return false;
      }
    },
  });
  if (sleepSec > 0) sleep(sleepSec);
}
