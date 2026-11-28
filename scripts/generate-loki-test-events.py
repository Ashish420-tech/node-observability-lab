#!/usr/bin/env python3
# Generate synthetic Loki events for alert and dashboard verification.
import json
import time
import urllib.request

# Loki push endpoint available on the local office-laptop network.
LOKI_PUSH_URL = "http://127.0.0.1:3100/loki/api/v1/push"

# Generate one timestamp shared by the synthetic events.
now_nanoseconds = str(int(time.time() * 1_000_000_000))
streams = []

# Send an ERROR and WARN event for each application service.
for service in ("auth-service", "product-service", "order-service"):
    for level, message in (
        ("ERROR", "DUMMY_FAILURE verification: synthetic database unavailable event"),
        ("WARN", "DUMMY_WARNING verification: synthetic elevated latency event"),
    ):
        record = {
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "level": level,
            "service": service,
            "environment": "development",
            "message": message,
            "trace_id": "dummy-trace",
            "span_id": "dummy-span",
        }
        streams.append({
            "stream": {
                "service": service,
                "level": level,
                "environment": "development",
                "source": "dummy-test",
            },
            "values": [[now_nanoseconds, json.dumps(record)]],
        })

request = urllib.request.Request(
    LOKI_PUSH_URL,
    data=json.dumps({"streams": streams}).encode("utf-8"),
    method="POST",
    headers={"Content-Type": "application/json"},
)

with urllib.request.urlopen(request, timeout=10) as response:
    print("Loki response:", response.status)
