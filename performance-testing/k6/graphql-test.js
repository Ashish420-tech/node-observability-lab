import http from 'k6/http'; import { check } from 'k6';
export const options={vus:Number(__ENV.VUS||5),duration:__ENV.DURATION||'1m',thresholds:{http_req_failed:['rate<0.05'],http_req_duration:['p(95)<1500']}};
export default function(){const url=`${__ENV.BASE_URL||'http://localhost:4000'}/graphql`;const query={query:'query { products(limit: 10) { items { id name stock } total } }'};const r=http.post(url,JSON.stringify(query),{headers:{'Content-Type':'application/json'}});check(r,{graphql_ok:r.status===200&&!JSON.parse(r.body).errors})}
