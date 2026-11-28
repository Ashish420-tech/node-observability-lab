import http from 'k6/http'; import { check, sleep } from 'k6';
export const options={vus:Number(__ENV.VUS||1),duration:__ENV.DURATION||'30s',thresholds:{http_req_failed:['rate<0.05'],http_req_duration:['p(95)<1000']}};
export default function(){const r=http.get(`${__ENV.BASE_URL||'http://localhost:4000'}/health`);check(r,{status_is_200:r.status===200});sleep(1)}
