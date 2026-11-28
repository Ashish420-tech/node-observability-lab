import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { context, trace, SpanStatusCode } from '@opentelemetry/api';

export function startTelemetry(serviceName: string) {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://alloy:4318';
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      'service.name': serviceName,
      'service.version': process.env.SERVICE_VERSION || '1.0.0',
      'deployment.environment': process.env.ENVIRONMENT || 'development'
    }),
    traceExporter: new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }),
    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({ url: `${endpoint}/v1/metrics` }),
      exportIntervalMillis: 15000
    }),
    instrumentations: [getNodeAutoInstrumentations({
      '@opentelemetry/instrumentation-pg': { enhancedDatabaseReporting: true },
      '@opentelemetry/instrumentation-http': { ignoreIncomingRequestHook: req => req.url === '/health' }
    })]
  });
  sdk.start();
  process.on('SIGTERM', () => sdk.shutdown().finally(() => process.exit(0)));
}

export interface LogFields {
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';
  service: string;
  environment: string;
  message: string;
  trace_id?: string;
  span_id?: string;
  request_id?: string;
  [key: string]: unknown;
}

export function log(fields: LogFields) {
  const span = trace.getSpan(context.active());
  const spanContext = span?.spanContext();
  const record = {
    timestamp: new Date().toISOString(),
    ...fields,
    trace_id: fields.trace_id || (spanContext?.traceId),
    span_id: fields.span_id || (spanContext?.spanId)
  };
  const line = JSON.stringify(record);
  if (fields.level === 'ERROR') console.error(line); else console.log(line);
}

export function recordError(error: unknown, message: string) {
  const span = trace.getActiveSpan();
  if (span) {
    span.recordException(error instanceof Error ? error : new Error(message));
    span.setStatus({ code: SpanStatusCode.ERROR, message });
  }
}
