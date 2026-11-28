import http from 'k6/http'; import { check, sleep } from 'k6';
export const options={vus:Number(__ENV.VUS||10),duration:__ENV.DURATION||'2m',thresholds:{http_req_failed:['rate<0.05'],http_req_duration:['p(95)<1000'],http_req_duration:['p(99)<2000']}};
export default function(){const base=__ENV.BASE_URL||'http://localhost:3103';const r=http.get(`${base}/products?page=1&limit=20`);check(r,{products_success:r.status===200&&r.json('items')!==undefined});sleep(0.5)}
