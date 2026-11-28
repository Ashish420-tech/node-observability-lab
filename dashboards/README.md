# Dashboards

Import each JSON file through Grafana Cloud **Dashboards > New > Import**. Configure these datasource variables/placeholders:

- `PROMETHEUS_DATASOURCE_UID`: Grafana Cloud Prometheus datasource UID
- `LOKI_DATASOURCE_UID`: Grafana Cloud Loki datasource UID
- `TEMPO_DATASOURCE_UID`: Grafana Cloud Tempo datasource UID

Metric names are based on OTel HTTP semantic conventions and Alloy embedded exporters. Validate metric discovery in Explore and adapt labels if your Grafana Cloud tenant normalizes names differently.

## Local dashboards created

- Loki: `http://127.0.0.1:3200/d/LOCAL_LOKI_OVERVIEW/local-loki-overview`
- Tempo tracing: `http://127.0.0.1:3200/d/LOCAL_TEMPO_TRACING/local-tempo-tracing`
- Container activity: `http://127.0.0.1:3200/d/LOCAL_CONTAINER_OVERVIEW/local-container-overview`

The Loki and container dashboards use the existing local Loki datasource (`UID: loki`). The container dashboard is log-based and does not claim CPU, memory, network, or filesystem metrics that require a Prometheus-compatible datasource.

The Tempo dashboard is prepared with datasource UID `tempo`. Configure Grafana with a Tempo datasource later through Grafana Cloud or an explicitly approved local Tempo deployment, then set the datasource UID to `tempo`. No local Tempo container is included by default because this project uses Grafana Alloy as the central collector.
