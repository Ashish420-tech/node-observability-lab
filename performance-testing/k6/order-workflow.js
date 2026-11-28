import http from 'k6/http'; import { check, sleep } from 'k6';
export const options={vus:Number(__ENV.VUS||3),duration:__ENV.DURATION||'1m',thresholds:{http_req_failed:['rate<0.10'],http_req_duration:['p(95)<2000']}};
export default function(){const base=__ENV.BASE_URL||'http://localhost:4000';const products=http.get(`${base.replace(':4000',':3103')}/products?limit=1`);check(products,{products_available:products.status===200});sleep(0.5)}
