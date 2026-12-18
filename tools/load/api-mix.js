import http from 'k6/http';
import { Counter } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:8081/api').replace(/\/+$/, '');
const RATE = Number(__ENV.RATE || 30);
const DURATION = __ENV.DURATION || '3m';
const PRE_VUS = Number(__ENV.PRE_VUS || 30);

if (!Number.isFinite(RATE) || RATE <= 0) {
  throw new Error(`invalid RATE "${__ENV.RATE}", expected a positive number`);
}
if (!Number.isFinite(PRE_VUS) || PRE_VUS <= 0) {
  throw new Error(`invalid PRE_VUS "${__ENV.PRE_VUS}", expected a positive number`);
}

const businessError = new Counter('business_error');

export const options = {
  scenarios: {
    steady: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: PRE_VUS,
      maxVUs: 100,
    },
  },
  thresholds: {
    'http_reqs{phase:steady}': ['count>0'],
    'http_req_failed{phase:steady}': ['rate<0.01'],
    business_error: ['count==0'],
    'http_req_duration{phase:steady}': ['p(95)<1000'],
    dropped_iterations: ['count==0'],
  },
};

const ENDPOINTS = [
  { name: 'home', weight: 1, path: '/client/catalog/home', auth: false },
  {
    name: 'doctors',
    weight: 2,
    path: '/client/catalog/doctors?pageNum=1&pageSize=10',
    auth: false,
  },
  {
    name: 'schedules',
    weight: 2,
    path: '/client/catalog/doctors/9001/schedules',
    auth: false,
  },
  {
    name: 'notices',
    weight: 1,
    path: '/client/catalog/notices?pageNum=1&pageSize=10',
    auth: false,
  },
  { name: 'pet', weight: 1, path: '/client/pet', auth: true },
  {
    name: 'appointment',
    weight: 1,
    path: '/client/appointment/page?pageNum=1&pageSize=10',
    auth: true,
  },
];

const TOTAL_WEIGHT = ENDPOINTS.reduce((sum, ep) => sum + ep.weight, 0);

function pickEndpoint() {
  let roll = Math.random() * TOTAL_WEIGHT;
  for (const ep of ENDPOINTS) {
    roll -= ep.weight;
    if (roll < 0) {
      return ep;
    }
  }
  return ENDPOINTS[ENDPOINTS.length - 1];
}

function parseJson(res) {
  try {
    return res.json();
  } catch (e) {
    return null;
  }
}

export function setup() {
  const res = http.post(
    `${BASE_URL}/client/auth/login`,
    JSON.stringify({ username: 'itload', password: '123456' }),
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { phase: 'setup' },
    },
  );

  const body = parseJson(res);
  if (res.status !== 200 || !body || body.code !== 200 || !body.data || !body.data.token) {
    throw new Error(
      `login failed: HTTP ${res.status}, body=${String(res.body).slice(0, 300)}`,
    );
  }
  return { token: body.data.token };
}

export default function (data) {
  const ep = pickEndpoint();
  const headers = {};
  if (ep.auth) {
    headers.Authorization = `Bearer ${data.token}`;
  }

  const res = http.get(`${BASE_URL}${ep.path}`, {
    headers,
    tags: { phase: 'steady', endpoint: ep.name },
  });

  const body = parseJson(res);
  if (res.status !== 200 || !body || body.code !== 200) {
    const businessCode = body ? body.code : undefined;
    businessError.add(1, { phase: 'steady', endpoint: ep.name });
    console.warn(
      `business error endpoint=${ep.name}: HTTP ${res.status}, code=${businessCode}, `
        + `body=${String(res.body).slice(0, 200)}`,
    );
  }
}