import http from 'k6/http'; import { check, sleep } from 'k6';
export const options={stages:[{duration:'30s',target:Number(__ENV.VUS||25)},{duration:'2m',target:Number(__ENV.VUS||50)},{duration:'30s',target:0}],thresholds:{http_req_failed:['rate<0.10'],http_req_duration:['p(95)<2000']}};
export default function(){const r=http.get(`${__ENV.BASE_URL||'http://localhost:3103'}/products`);check(r,{available:r.status===200});sleep(0.2)}
