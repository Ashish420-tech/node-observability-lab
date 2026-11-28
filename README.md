# Enterprise Node.js Observability Lab

A complete local and Kubernetes observability project for Node.js microservices, PostgreSQL, Docker, Linux, Prometheus-compatible exporters, Grafana, Grafana Alloy, Loki, Tempo, Minikube, EKS, and Argo CD.

> This repository is designed to run on an office laptop in Docker Desktop or Docker Engine. Grafana Cloud credentials are optional. The default local stack runs Grafana, Loki, Prometheus, Node Exporter, cAdvisor, PostgreSQL Exporter, and Grafana Alloy locally.

> Architecture rule: Grafana Alloy is the central telemetry collector. A standalone Prometheus server is not used as the collector: Prometheus is used only as local metrics storage/query service, and Alloy exports compatible metrics to Prometheus-compatible destinations.

## Repository

```text
https://github.com/Ashish420-tech/node-observability-lab
```

Clone on a new laptop:

```bash
# Clone the complete source repository.
git clone https://github.com/Ashish420-tech/node-observability-lab.git

# Enter the project directory.
cd node-observability-lab
```

## What Runs Locally

| Component | Host address | Purpose |
|---|---|---|
| Apollo Router | `http://127.0.0.1:4401/graphql` | GraphQL gateway |
| Auth REST/GraphQL | `http://127.0.0.1:3102` | Users, JWT, login |
| Product REST/GraphQL | `http://127.0.0.1:3103` | Product catalog |
| Order REST/GraphQL | `http://127.0.0.1:3104` | Orders and transactions |
| PostgreSQL | Private Docker network only | Application database |
| Grafana | `http://127.0.0.1:3200` | Dashboards and alerts |
| Prometheus | `http://127.0.0.1:9090` | Local metrics storage |
| Loki | `http://127.0.0.1:3100` | Local application/container logs |
| Grafana Alloy | `http://127.0.0.1:12345` | Central telemetry collector |
| Node Exporter | Internal Docker network | Linux host metrics |
| cAdvisor | Internal Docker network | Docker container metrics |
| PostgreSQL Exporter | Internal Docker network | PostgreSQL metrics |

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

## Office Laptop Prerequisites

Install these versions before starting:

- Docker Desktop or Docker Engine with Compose v2
- Minimum 8 GB RAM allocated to Docker; 12 GB is recommended
- Minimum 20 GB free disk space
- Git
- Node.js 24 and npm 11 or newer
- `curl`
- Optional: `kubectl`, `minikube`, `helm`, `argocd`, AWS CLI
- Optional: k6 for load testing

Verify prerequisites:

```bash
# Confirm Docker and Compose are available.
docker version
docker compose version

# Confirm Git and Node.js are available.
git --version
node --version
npm --version

# Confirm Kubernetes tools only if Kubernetes is needed.
kubectl version --client
minikube version
argocd version --client 2>/dev/null || true
helm version 2>/dev/null || true
```

If Docker cannot start, enable virtualization in laptop BIOS/UEFI, enable WSL 2 on Windows, or start Docker Desktop before continuing.

## First-Time Local Setup

```bash
# Clone and enter the repository.
git clone https://github.com/Ashish420-tech/node-observability-lab.git
cd node-observability-lab

# Install JavaScript dependencies and build TypeScript packages.
npm install
npm test
npm run build

# Validate all configuration before deployment.
npm run validate:graphql
docker compose config
kubectl kustomize kubernetes/overlays/minikube >/dev/null
kubectl kustomize kubernetes/overlays/eks >/dev/null

# Create local environment values.
cp .env.example .env
```

Edit `.env` only for real secrets or Grafana Cloud integration. Development defaults may be used for a lab environment. Never commit `.env`.

## Docker Compose Startup

The stack maps the GraphQL gateway to host port `4401` because port `4000` may already be used by other office applications.

```bash
# Pull and build all application images.
docker compose build

# Start the complete local stack.
docker compose up -d

# Observe container startup.
docker compose ps
docker compose logs --tail=100
```

Wait for PostgreSQL, Auth, Product, and Order to report healthy:

```bash
# Check container health and status.
docker compose ps

# Check application health endpoints.
curl -fsS http://127.0.0.1:3102/health
curl -fsS http://127.0.0.1:3103/health
curl -fsS http://127.0.0.1:3104/health

# Verify Alloy.
curl -fsS http://127.0.0.1:12345/-/healthy

# Verify Prometheus.
curl -fsS http://127.0.0.1:9090/-/healthy
curl -fsS 'http://127.0.0.1:9090/api/v1/query?query=up'
```

If a container is unhealthy, inspect only that service:

```bash
docker compose logs --tail=150 auth-service
docker compose logs --tail=150 product-service
docker compose logs --tail=150 order-service
docker compose logs --tail=150 alloy
docker compose logs --tail=150 gateway
```

## Database Setup

PostgreSQL starts automatically with the scripts mounted into `/docker-entrypoint-initdb.d`:

- `database/init/01-schema.sql`
- `database/init/02-seed.sql`

Inspect the database:

```bash
# Open PostgreSQL shell.
docker compose exec postgres psql -U observability -d observability

# List tables.
\dt

# Quit PostgreSQL shell.
\q
```

PostgreSQL is not published to the host. Use `docker compose exec` for local administration.

Reset only the lab database:

```bash
# Stop containers and delete named database data.
docker compose down -v

# Recreate a clean database and application stack.
docker compose up -d --build
```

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

- `https://github.com/Ashish420-tech/node-observability-lab.git` is the source repository URL
- `kubernetes/overlays/minikube` with `kubernetes/overlays/eks` for an EKS application
- `change-me` in Grafana Kubernetes credentials with a secure secret managed outside Git

Argo CD sync behavior uses prune and self-heal for configuration drift.

## Office Laptop End-to-End Runbook

Run these commands in one sequence after Docker Desktop and the repository are ready:

```bash
# 1. Validate source and configuration.
npm install
npm test
npm run build
npm run validate:graphql
docker compose config

# 2. Start application, database, metrics, logs, and telemetry services.
docker compose up -d --build

# 3. Confirm container state.
docker compose ps

# 4. Confirm application health.
curl -fsS http://127.0.0.1:3102/health
curl -fsS http://127.0.0.1:3103/health
curl -fsS http://127.0.0.1:3104/health

# 5. Confirm telemetry health.
curl -fsS http://127.0.0.1:12345/-/healthy
curl -fsS http://127.0.0.1:9090/-/healthy

# 6. Confirm gateway GraphQL.
curl -fsS -X POST http://127.0.0.1:4401/graphql \
  -H 'Content-Type: application/json' \
  -d '{"query":"query { products(limit: 10) { items { id name stock } total } }"}'
```

If host port `4401` is unavailable, find the allocated gateway mapping:

```bash
# Confirm the actual gateway port mapping.
docker compose ps gateway

# Avoid stopping unrelated services; change only the Compose host-side port.
```

## Grafana Local URLs

Open these dashboards from the office laptop:

```text
Prometheus Host & Container:
http://127.0.0.1:3200/d/LOCAL_PROM_HOST_CONTAINER/prometheus-host-and-container-metrics

Loki Logs:
http://127.0.0.1:3200/d/LOCAL_LOKI_OVERVIEW/local-loki-overview

Host & Container Health:
http://127.0.0.1:3200/d/LOCAL_HOST_CONTAINER_HEALTH/local-host-and-container-health

Tempo Tracing:
http://127.0.0.1:3200/d/LOCAL_TEMPO_TRACING/local-tempo-tracing
```

Grafana datasource configuration:

| Datasource | UID | URL |
|---|---|---|
| Prometheus | `prometheus` | `http://prometheus:9090` |
| Loki | `loki` | `http://loki:3100` |
| Tempo | `tempo` | Configure only after a Tempo endpoint exists |

The current Tempo panel is intentionally non-destructive: it will remain unavailable until a Tempo datasource is configured.

## Metrics Verification

```bash
# Verify Prometheus itself.
curl -fsS http://127.0.0.1:9090/-/healthy

# Verify Node Exporter host metrics.
curl -fsS 'http://127.0.0.1:9090/api/v1/query?query=node_memory_MemTotal_bytes'

# Verify cAdvisor container metrics.
curl -fsS 'http://127.0.0.1:9090/api/v1/query?query=container_memory_usage_bytes'

# Verify PostgreSQL exporter.
curl -fsS 'http://127.0.0.1:9090/api/v1/query?query=pg_up'

# Verify every discovered scrape target.
curl -fsS 'http://127.0.0.1:9090/api/v1/query?query=up'
```

A target is usable when `up == 1`.

## Loki Verification

```bash
# List available Loki labels.
curl -fsS http://127.0.0.1:3100/loki/api/v1/labels

# Query application and container logs.
curl -fsS -G 'http://127.0.0.1:3100/loki/api/v1/query_range' \
  --data-urlencode 'query={service=~"auth-service|product-service|order-service|gateway|alloy"}' \
  --data-urlencode 'limit=100'
```

Dummy test events should never contain secrets. The existing project can push synthetic events with `level=ERROR`, `level=WARN`, and `source=dummy-test` for alert verification.

## Minikube Setup

```bash
# Reinstall only if the current cluster is broken.
minikube delete --all --purge

# Create a resource-controlled office-laptop cluster.
minikube start --driver=docker --cpus=4 --memory=8192mb --disk-size=30g --addons=metrics-server

# Validate current context and cluster nodes.
kubectl config current-context
kubectl get nodes
kubectl top nodes

# Render and validate the local cluster overlay.
kubectl kustomize kubernetes/overlays/minikube >/dev/null

# Deploy observability workloads.
kubectl apply -k kubernetes/overlays/minikube

# Wait for core deployments.
kubectl -n node-observability rollout status deployment/prometheus --timeout=180s
kubectl -n node-observability rollout status deployment/grafana --timeout=180s
kubectl -n node-observability rollout status daemonset/node-exporter --timeout=180s
kubectl -n node-observability rollout status daemonset/cadvisor --timeout=180s
kubectl -n node-observability rollout status daemonset/alloy --timeout=180s

# Inspect final workload status.
kubectl -n node-observability get pods,svc,ds,deployment
```

Port-forward cluster Grafana:

```bash
kubectl -n node-observability port-forward svc/grafana 32300:3000
```

Open `http://127.0.0.1:32300`.

Port-forward cluster Prometheus:

```bash
kubectl -n node-observability port-forward svc/prometheus 39090:9090
```

Open `http://127.0.0.1:39090`.

## Argo CD Setup

```bash
# Create Argo CD namespace.
kubectl create namespace argocd --dry-run=client -o yaml | kubectl apply -f -

# Install official Argo CD manifests.
kubectl apply --server-side --force-conflicts -n argocd -f \
  https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml

# Wait for core components.
kubectl -n argocd rollout status deployment/argocd-server --timeout=180s
kubectl -n argocd rollout status deployment/argocd-repo-server --timeout=180s
kubectl -n argocd rollout status statefulset/argocd-application-controller --timeout=180s

# Apply the observability Application.
kubectl apply -f argocd/application.yaml

# Inspect synchronization.
kubectl -n argocd get application node-observability -o wide
kubectl -n argocd get pods
```

Port-forward Argo CD:

```bash
kubectl -n argocd port-forward svc/argocd-server 8080:443
```

Open `https://127.0.0.1:8080`.

Get and change the initial admin password:

```bash
kubectl -n argocd get secret argocd-initial-admin-secret \
  -o jsonpath='{.data.password}' | base64 -d && printf '\n'

argocd login 127.0.0.1:8080 --insecure --username admin --password '<INITIAL_PASSWORD>'
argocd account update-password
```

## EKS Setup

Run this only after an AWS context and cluster are available:

```bash
# Verify AWS identity and update kubeconfig.
aws sts get-caller-identity
aws eks update-kubeconfig --name <EKS_CLUSTER_NAME> --region <AWS_REGION>

# Verify the active context.
kubectl config current-context
kubectl get nodes

# Render and validate the EKS overlay.
kubectl kustomize kubernetes/overlays/eks >/dev/null

# Deploy the EKS observability resources.
kubectl apply -k kubernetes/overlays/eks
kubectl -n node-observability get pods,svc,ds,deployment
```

Before EKS production use:

- Replace development Grafana credentials with Kubernetes Secrets or External Secrets
- Use persistent volume claims for Prometheus data
- Configure Loki and Tempo endpoints
- Configure private ingress and TLS
- Configure IAM roles for service accounts only for AWS integrations that are required
- Configure notification channels outside source control
- Add resource requests/limits and pod disruption budgets

## k6 Load Testing

```bash
k6 run performance-testing/k6/smoke-test.js
k6 run -e BASE_URL=http://127.0.0.1:3103 performance-testing/k6/load-test.js
k6 run performance-testing/k6/stress-test.js
k6 run performance-testing/k6/graphql-test.js
k6 run performance-testing/k6/order-workflow.js
```

Never run stress tests against production or a shared office environment.

## Failure Tests

```bash
./scripts/failure-simulation.sh auth-down
./scripts/failure-simulation.sh order-errors
./scripts/failure-simulation.sh postgres-down
./scripts/failure-simulation.sh high-cpu
./scripts/failure-simulation.sh high-memory
```

Restore the lab stack after a destructive failure test:

```bash
docker compose up -d --build
docker compose ps
```

## Troubleshooting

### Port Already Allocated

```bash
# Find listeners using common project ports.
ss -ltnp | grep ':4401' || true
ss -ltnp | grep ':3200' || true
ss -ltnp | grep ':9090' || true
ss -ltnp | grep ':3100' || true

# List Docker port mappings.
docker ps --format '{{.Names}} {{.Ports}}'
```

Change only the host side of the Compose port mapping. Keep the container-side port unchanged.

### Node Service Marked Unhealthy

```bash
# Test health checks inside each container.
docker compose exec auth-service sh -c 'wget -q --spider http://127.0.0.1:3102/health; echo auth=$?' 
docker compose exec product-service sh -c 'wget -q --spider http://127.0.0.1:3103/health; echo product=$?' 
docker compose exec order-service sh -c 'wget -q --spider http://127.0.0.1:3104/health; echo order=$?' 

# Inspect logs.
docker compose logs --tail=100 auth-service
docker compose logs --tail=100 product-service
docker compose logs --tail=100 order-service
```

The health checks intentionally use IPv4 loopback because Alpine can resolve `localhost` to IPv6 first.

### Missing Instrumentation Module

Rebuild the local service images:

```bash
docker compose build --no-cache auth-service product-service order-service
docker compose up -d --force-recreate auth-service product-service order-service
```

### Alloy Does Not Start

```bash
docker compose logs --tail=200 alloy
docker compose exec alloy /bin/alloy fmt --verify /etc/alloy/config.alloy
```

Remove unsupported Grafana Cloud placeholders or experimental components that do not match the Alloy image version.

### Prometheus Does Not Show Targets

```bash
curl -fsS 'http://127.0.0.1:9090/api/v1/targets'
curl -fsS 'http://127.0.0.1:9090/api/v1/query?query=up'
```

Expected jobs include Node Exporter, cAdvisor, PostgreSQL Exporter, and Alloy.

### Grafana Cannot Query Prometheus

Verify the local datasource:

```text
Name: Prometheus
UID: prometheus
Type: Prometheus
URL: http://prometheus:9090
Access: Server (default)
```

If Grafana is on another Docker network, Grafana and Prometheus must share a reachable Docker network.

### Minikube cAdvisor Crashes

```bash
kubectl -n node-observability get pod -l app=cadvisor -o wide
kubectl -n node-observability logs -l app=cadvisor --tail=100
kubectl -n node-observability describe pod -l app=cadvisor
```

Do not mount `/var/run` read-only into cAdvisor on Minikube because Kubernetes service-account mounts can conflict. Reapply the corrected manifest:

```bash
kubectl apply -k kubernetes/overlays/minikube
```

### Minikube Alloy Crashes

```bash
kubectl -n node-observability logs -l app=alloy --tail=100
kubectl -n node-observability describe pod -l app=alloy
```

The Kubernetes Alloy configuration should avoid experimental OTLP trace components unless stability flags and the installed Alloy version explicitly support them.

### Argo CD Sync Is Pending or Failed

```bash
kubectl -n argocd get application node-observability -o yaml
kubectl -n argocd describe application node-observability
kubectl -n argocd logs deployment/argocd-repo-server --tail=100
kubectl -n argocd logs statefulset/argocd-application-controller --tail=100
```

Private repository: configure a GitHub deploy key or Argo CD repository secret. Public repository: verify network and DNS access from the cluster.

## Shutdown and Cleanup

Stop Docker containers without deleting data:

```bash
docker compose stop
```

Remove containers and networks without deleting named volumes:

```bash
docker compose down
```

Delete lab database and metric data:

```bash
docker compose down -v
```

Stop Minikube:

```bash
minikube stop
```

Delete and purge Minikube:

```bash
minikube delete --all --purge
```

## Security Checklist

- Never commit `.env`, Grafana Cloud tokens, AWS keys, SSH keys, JWT secrets, or database passwords.
- Use strong unique database, Grafana, and JWT secrets outside the repository.
- Keep PostgreSQL private on the Docker network.
- Restrict Grafana and Argo CD exposure to trusted office networks.
- Replace `change-me` in Kubernetes Grafana secrets before shared use.
- Use External Secrets or Sealed Secrets for EKS.
- Use TLS for public Grafana and Argo CD endpoints.
- Do not run failure simulations against production systems.
- Review all network and host mounts before running on shared laptops.

## Architecture Diagram

### Docker and local observability flow

```mermaid
flowchart LR
    User[Developer or test client] --> Gateway[Apollo Router :4401]

    Gateway --> Auth[Auth Service :3102]
    Gateway --> Product[Product Service :3103]
    Gateway --> Order[Order Service :3104]

    Auth --> Postgres[(PostgreSQL)]
    Product --> Postgres
    Order --> Postgres

    Auth -->|OTLP HTTP| Alloy[Grafana Alloy]
    Product -->|OTLP HTTP| Alloy
    Order -->|OTLP HTTP| Alloy
    Gateway -->|OTLP GRPC| Alloy

    Docker[Docker daemon] -->|Container logs| Alloy
    NodeExporter[Node Exporter :9100] -->|Host metrics| Prometheus
    CAdvisor[cAdvisor :8080] -->|Container metrics| Prometheus
    PGExporter[PostgreSQL Exporter :9187] -->|Database metrics| Prometheus

    Alloy -->|Loki push| Loki[Loki :3100]
    Alloy -->|Prometheus-compatible scrape| Prometheus[Prometheus :9090]
    Alloy -->|Tempo OTLP, when configured| Tempo[Grafana Tempo]

    Loki --> Grafana[Grafana :3200]
    Prometheus --> Grafana
    Tempo --> Grafana

    subgraph Observability boundary
        Alloy
        Loki
        Prometheus
        Grafana
        Tempo
    end
```

### Kubernetes and GitOps flow

```mermaid
flowchart TD
    Developer[Developer] --> GitHub[GitHub repository]
    GitHub --> ArgoCD[Argo CD]
    ArgoCD -->|Kustomize sync| Minikube[Minikube cluster]
    ArgoCD -->|Future EKS sync| EKS[EKS cluster]

    subgraph Kubernetes cluster
        NodeExporterK8S[Node Exporter DaemonSet]
        CAdvisorK8S[cAdvisor DaemonSet]
        AlloyK8S[Grafana Alloy DaemonSet]
        PrometheusK8S[Prometheus Deployment]
        GrafanaK8S[Grafana Deployment]

        NodeExporterK8S -->|Node metrics| PrometheusK8S
        CAdvisorK8S -->|Pod and container metrics| PrometheusK8S
        AlloyK8S -->|OTLP and scraper metrics| PrometheusK8S
        AppPods[Node.js and PostgreSQL pods] -->|Pod metrics and OTLP| AlloyK8S
        PrometheusK8S --> GrafanaK8S
    end

    Minikube --> NodeExporterK8S
    EKS --> NodeExporterK8S
```
