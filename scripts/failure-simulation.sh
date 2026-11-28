#!/usr/bin/env sh
set -eu
scenario=${1:-help}
case "$scenario" in
  auth-down) docker compose stop auth-service; echo "Stopped auth-service; verify recovery with docker compose start auth-service";;
  product-slow) echo "Use a local network delay policy; container is intentionally left unchanged";;
  order-errors) echo "Create invalid order payload: curl -X POST http://localhost:3104/orders -H 'Content-Type: application/json' -d '{}'";;
  postgres-down) docker compose stop postgres; echo "Stopped PostgreSQL; recover with docker compose start postgres";;
  postgres-slow) docker compose exec postgres sh -c "echo 'Run EXPLAIN ANALYZE and pg_sleep in a disposable transaction'";;
  high-cpu) docker compose exec -d auth-service sh -c 'node -e "setInterval(()=>{for(let i=0;i<1e7;i++){}},1)"' || true;;
  high-memory) docker compose exec -d auth-service sh -c 'node -e "const x=[];setInterval(()=>x.push(Buffer.alloc(2*1024*1024)),100)"' || true;;
  *) echo "Usage: $0 {auth-down|product-slow|order-errors|postgres-down|postgres-slow|high-cpu|high-memory}"; exit 1;;
esac
