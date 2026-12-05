/*
 * k6 load test template. Run: k6 run -e BASE_URL=http://localhost:8000 -e PROFILE=smoke load.js
 *   --summary-export=k6-summary.json   then: node <load-test skill>/scripts/load-summary.mjs k6-summary.json
 */
import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8000';
const PROFILES = {
  smoke: [{ duration: '30s', target: 2 }],
  load: [{ duration: '1m', target: 20 }, { duration: '3m', target: 20 }, { duration: '1m', target: 0 }],
  stress: [{ duration: '2m', target: 50 }, { duration: '3m', target: 100 }, { duration: '2m', target: 0 }],
  spike: [{ duration: '20s', target: 5 }, { duration: '10s', target: 150 }, { duration: '1m', target: 5 }]
};

export const options = {
  stages: PROFILES[__ENV.PROFILE || 'smoke'],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500', 'p(99)<1500'],
    checks: ['rate>0.99']
  }
};

export function setup() {
  const res = http.post(`${BASE_URL}/api/login`, JSON.stringify({ email: __ENV.USER_EMAIL, password: __ENV.USER_PASSWORD }), {
    headers: { 'Content-Type': 'application/json' }
  });
  return { token: res.json('token') };
}

export default function (data) {
  const params = { headers: { Authorization: `Bearer ${data.token}` }, tags: { name: 'list orders' } };
  group('browse', () => {
    const res = http.get(`${BASE_URL}/api/orders?page=1`, params);
    check(res, { 'status 200': (r) => r.status === 200, 'has data': (r) => Array.isArray(r.json('data')) });
  });
  sleep(1);
}
