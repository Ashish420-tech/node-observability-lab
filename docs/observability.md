# Observability implementation

## Metrics

OTel auto-instrumentation generates HTTP, runtime, GC, event loop, heap, and PostgreSQL spans and metrics. OTLP HTTP metrics enter Alloy at `:4318/v1/metrics`, pass batching, convert to Prometheus-compatible metrics, and reach the configurable remote-write endpoint. Unix, cAdvisor, and postgres-exporter metrics use Alloy scrape pipelines.

## Traces

Node OTLP HTTP and Apollo Router OTLP gRPC trace context reaches Alloy. Batch processing forwards traces to the configurable Tempo OTLP endpoint. W3C trace context propagates in HTTP headers and subgraph routing. Authorization and GraphQL password variables are not logged.

## Logs

Express services emit JSON records with timestamp, level, service, environment, message, trace_id, span_id, and request_id. Alloy uses Docker discovery and JSON parsing, extracts labels, and forwards to Loki.

## Grafana Cloud credentials

No credentials are present in source or default Compose values. Configure `.env` only after receiving tenant endpoints and credentials from the administrator.
