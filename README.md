# Enterprise Node.js Microservices Observability Platform

A production-style Node.js 24 lab using Express, Apollo Router, PostgreSQL, OpenTelemetry, and Grafana Alloy. Alloy is the only telemetry collector; there is no local Prometheus, Loki, Tempo, Mimir, Grafana, or Alertmanager deployment.

## Architecture

- Apollo Router gateway on `4000` (GraphQL `/graphql`; health at router `8088/health`)
- Auth service REST/GraphQL on `3102`
- Product service REST/GraphQL on `3103`
- Order service REST/GraphQL on `3104`
- PostgreSQL `5432` on the private Docker network only
- PostgreSQL exporter for Alloy to scrape database metrics
- Grafana Alloy OTLP receivers on `4317/4318`, plus host, Docker, PostgreSQL, log, trace, and metrics pipelines

## Prerequisites

- Docker Engine and Docker Compose v2
- Node.js 24 and npm 11+ for local builds
- k6 for load testing
- Optional Grafana Alloy binary for standalone config validation

## Quick start

```bash
cp .env.example .env
# Edit placeholders only if Grafana Cloud is available.
docker compose up -d --build
docker compose ps
docker compose logs -f
```

The default configuration is validation-friendly and does not invent Grafana Cloud credentials. PostgreSQL credentials remain environment-configured and default to development placeholders.

## API examples

```bash
curl http://localhost:3102/health
curl http://localhost:3103/products
curl -X POST http://localhost:3102/auth/register -H 'Content-Type: application/json' -d '{"email":"demo@example.com","password":"StrongPass123","name":"Demo User"}'
curl -X POST http://localhost:3102/auth/login -H 'Content-Type: application/json' -d '{"email":"demo@example.com","password":"StrongPass123"}'
```

Register first to obtain a JWT, then:

```bash
TOKEN=... 
curl -H "Authorization: Bearer $TOKEN" http://localhost:3104/orders
curl -X POST http://localhost:3104/orders -H 'Authorization: Bearer '$TOKEN -H 'Content-Type: application/json' -d '{"items":[{"productId":"<UUID>","quantity":1}]}'
```

## GraphQL examples

```bash
curl -X POST http://localhost:4000/graphql -H 'Content-Type: application/json' -d '{"query":"query { products(limit:10) { items { id name stock } total } }"}'
```

Register:

```graphql
mutation {
  register(email:"demo@example.com",password:"StrongPass123",name:"Demo User") {
    token
    user { id email name }
  }
}
```

Login and create an order require a valid user and product UUID:

```graphql
mutation Login($email: String!, $password: String!) {
  login(email:$email,password:$password) { token user { id name } }
}
```

```graphql
mutation {
  createOrder(items:[{productId:"<UUID>",quantity:1}]) {
    id status total
  }
}
```

## Database

The `postgres` service creates the schema automatically through `database/init/01-schema.sql` and seeds example products through `02-seed.sql`. The migration file `database/migrations/001_initial.sql` documents rerun behavior. PostgreSQL is not published to the host.

```bash
docker compose exec postgres psql -U observability -d observability -c '\dt'
```

## OpenTelemetry and Grafana Cloud

All Node.js services export OTLP HTTP traces and metrics to `http://alloy:4318`. Apollo Router exports OTLP to Alloy on `4317`. Alloy also collects Docker logs, host metrics, cAdvisor container metrics, and PostgreSQL exporter metrics.

Required later from the Grafana Cloud administrator:

- `GRAFANA_CLOUD_OTLP_ENDPOINT` or tenant-specific OTLP endpoint
- `GRAFANA_CLOUD_PROMETHEUS_URL`
- `GRAFANA_CLOUD_PROMETHEUS_USER`
- `GRAFANA_CLOUD_LOKI_URL`
- `GRAFANA_CLOUD_LOKI_USER`
- `GRAFANA_CLOUD_TEMPO_OTLP_ENDPOINT`
- `GRAFANA_CLOUD_TEMPO_USER`
- `GRAFANA_CLOUD_TOKEN`

Place these in `.env`; never commit real values. Alloy fallbacks use non-cloud validation endpoints and do not authenticate.

## Grafana dashboards and alerts

Import JSON files in `dashboards/` after creating Prometheus, Loki, and Tempo datasources. Set datasource UIDs in Grafana, as documented in `dashboards/README.md`. Import alert examples in `alerts/` as metric alerts and adjust metric discovery where Grafana Cloud applies tenant-specific normalization. Evaluation defaults are 1 minute with severity labels.

## k6

```bash
k6 run performance-testing/k6/smoke-test.js
k6 run -e BASE_URL=http://localhost:3103 performance-testing/k6/load-test.js
k6 run performance-testing/k6/stress-test.js
k6 run performance-testing/k6/graphql-test.js
k6 run performance-testing/k6/order-workflow.js
```

Default smoke/load settings are intentionally moderate. Increase `VUS` and `DURATION` only in a controlled environment.

## Failure simulations

```bash
./scripts/failure-simulation.sh auth-down
./scripts/failure-simulation.sh order-errors
./scripts/failure-simulation.sh postgres-down
./scripts/failure-simulation.sh high-cpu
./scripts/failure-simulation.sh high-memory
```

Only run these scenarios in the lab. Stop destructive simulations and restore services immediately.

## Validation

```bash
npm install
npm test
npm run build
npm run validate:graphql
npm run validate:compose
docker compose config
```

Standalone Alloy validation: `docker run --rm -v "$PWD/alloy:/etc/alloy:ro" grafana/alloy:v1.11.0 fmt --verify /etc/alloy/config.alloy`.

## Security

Use strong unique secrets, restrict CORS, keep PostgreSQL private, and never commit `.env`. JWTs, passwords, database credentials, API keys, and sensitive GraphQL variables are excluded from application logs. Containers run as non-root where Node base-image build supports it.

## Local Prometheus and server monitoring

The local stack now includes Prometheus plus the Prometheus-compatible exporters required for host and container visibility:

- `node-exporter`: Linux host CPU, memory, filesystem, disk I/O, network, load, uptime, and process metrics
- `cAdvisor`: container CPU, memory, network, filesystem, and lifecycle metrics
- `postgres-exporter`: PostgreSQL connections, transactions, locks, database size, and availability
- `prometheus`: local time-series storage and PromQL query endpoint
- `alloy`: centralized OTLP, Docker log, host, container, and PostgreSQL collection

Prometheus is available at `http://127.0.0.1:9090`. Grafana is available at `http://127.0.0.1:3200` and uses the local Prometheus datasource UID `prometheus` and Loki datasource UID `loki`.

```bash
# Start the metrics stack.
docker compose up -d prometheus node-exporter cadvisor postgres-exporter alloy

# Verify targets and application metrics.
curl -fsS http://127.0.0.1:9090/-/healthy
curl -fsS 'http://127.0.0.1:9090/api/v1/query?query=up'
```

Open the dashboards:

- Host and container PromQL: `http://127.0.0.1:3200/d/LOCAL_PROM_HOST_CONTAINER/prometheus-host-and-container-metrics`
- Loki: `http://127.0.0.1:3200/d/LOCAL_LOKI_OVERVIEW/local-loki-overview`
- Host/container log and failure view: `http://127.0.0.1:3200/d/LOCAL_HOST_CONTAINER_HEALTH/local-host-and-container-health`
- Tempo: `http://127.0.0.1:3200/d/LOCAL_TEMPO_TRACING/local-tempo-tracing`

## Kubernetes with Argo CD

The `kubernetes/base` directory contains Namespace, Node Exporter, cAdvisor, Alloy, Prometheus, and Grafana manifests. Use Kustomize overlays for Minikube and EKS.

```bash
# Render and review a cluster overlay.
kubectl kustomize kubernetes/overlays/minikube
kubectl kustomize kubernetes/overlays/eks

# Deploy directly to the current kube context.
kubectl apply -k kubernetes/overlays/minikube

# Port-forward cluster Grafana.
kubectl -n node-observability port-forward svc/grafana 32300:3000
```

For EKS:

```bash
aws eks update-kubeconfig --name <EKS_CLUSTER_NAME> --region <AWS_REGION>
kubectl apply -k kubernetes/overlays/eks
kubectl -n node-observability get pods
```

## Pod and EKS observability

The Kubernetes manifests collect:

- Node-level CPU, memory, disk, network, load, and uptime metrics
- Pod/container CPU, memory, network, and filesystem metrics
- Kubernetes pod discovery and Prometheus annotation discovery
- OTLP application telemetry through the Alloy DaemonSet
- Grafana datasource provisioning for Prometheus, Loki, and Tempo

Pod annotations enable additional application scrape targets:

```yaml
metadata:
  annotations:
    prometheus.io/scrape: "true"
    prometheus.io/path: /metrics
    prometheus.io/port: "8080"
```

For production EKS, add IAM for workloads, restrict Grafana credentials with Kubernetes secrets or an external-secret controller, use persistent storage for Prometheus, configure Loki/Tempo endpoints, and attach workload identity for AWS CloudWatch and network telemetry only when explicitly required.

## Argo CD deployment

Install or configure Argo CD in the target cluster, then apply the repository application:

```bash
kubectl create namespace argocd --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml
kubectl -n argocd edit application node-observability
kubectl apply -f argocd/application.yaml
```

Before applying `argocd/application.yaml`, replace:

- `https://github.com/REPLACE_ME/node-observability-lab.git` with the published GitHub repository URL
- `kubernetes/overlays/minikube` with `kubernetes/overlays/eks` for an EKS application
- `change-me` in Grafana Kubernetes credentials with a secure secret managed outside Git

Argo CD sync behavior uses prune and self-heal for configuration drift.
