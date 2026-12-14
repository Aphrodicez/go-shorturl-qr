// Load test for GET /shorten/{code}, the lookup a redirect makes (it also counts the access).
// Run: k6 run -e API=https://<cloud-run-url> loadtest/lookup.js
import http from 'k6/http';
import { check } from 'k6';

const API = __ENV.API;
const LINKS = 20;

export const options = {
  scenarios: {
    rate20: {
      executor: 'constant-arrival-rate',
      rate: 20,
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
    rate50: {
      executor: 'constant-arrival-rate',
      rate: 50,
      timeUnit: '1s',
      duration: '60s',
      startTime: '65s',
      preAllocatedVUs: 50,
      maxVUs: 200,
    },
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
  // Always-true thresholds, only so the summary reports each rate separately.
  thresholds: {
    'http_req_duration{scenario:rate20}': ['p(95)>=0'],
    'http_req_duration{scenario:rate50}': ['p(95)>=0'],
    'http_req_failed{scenario:rate20}': ['rate>=0'],
    'http_req_failed{scenario:rate50}': ['rate>=0'],
  },
};

export function setup() {
  const codes = [];
  for (let i = 0; i < LINKS; i++) {
    const res = http.post(`${API}/shorten`, JSON.stringify({ url: `https://example.com/load/${i}` }), {
      headers: { 'Content-Type': 'application/json' },
    });
    if (res.status !== 201) throw new Error(`setup create failed: ${res.status} ${res.body}`);
    codes.push(res.json('shortCode'));
  }
  return { codes };
}

export default function ({ codes }) {
  const code = codes[Math.floor(Math.random() * codes.length)];
  const res = http.get(`${API}/shorten/${code}`, { tags: { name: 'GET /shorten/{code}' } });
  check(res, { 'status 200': (r) => r.status === 200 });
}

export function teardown({ codes }) {
  for (const code of codes) http.del(`${API}/shorten/${code}`);
}
