"""Parser for every log layout in the dataset.

Each line is reduced to (timestamp, service, trace_id, event, key/value pairs). Lines that share a trace id are
merged so the lookup key on a "started" line is joined to the resource and result on the "completed" line.
"""
from __future__ import annotations

import json
import re
from collections import OrderedDict
from datetime import datetime
from pathlib import Path

from ..models import Unit
from ..normalize import parse_ts
from .common import UnitFactory, system_for_resource

KV_RE = re.compile(r'([A-Za-z_][\w.]*)=("(?:[^"\\]|\\.)*"|\S+)')
BRACKET_RE = re.compile(r"^\[(\w+)\]\s+\[([\w-]+)\]\s+\[([\w-]+)\]\s+(\w+):\s*(.*)$")
SYSLOG_RE = re.compile(r"^<\d+>\d+\s+(\S+)\s+(\S+)\s+(\S+)\s+-\s+-\s+(.*)$")

# Keys whose value names the person or record a trace was looking for.
LOOKUP_KEYS = {"lookup_key", "match_key", "subject_key", "scan_key", "subject_ref", "correlation_key",
               "matched_value", "lookup_value"}
NOISE_SERVICES = {"log_router", "dns_cache", "feature_flags", "circuit_breaker", "queue_consumer",
                  "readback_collector", "attachment_preview"}


def _unquote(v: str) -> str:
    if len(v) >= 2 and v[0] == '"' and v[-1] == '"':
        v = v[1:-1].replace('\\"', '"')
    return v


def parse_kv(text: str) -> dict:
    out = {}
    for k, v in KV_RE.findall(text):
        out[k] = _unquote(v)
    if "message" in out and "=" in out["message"]:
        inner = parse_kv(out.pop("message"))
        out.update(inner)
    return out


def parse_line(line: str) -> tuple[datetime | None, dict]:
    line = line.rstrip("\n")
    if not line.strip():
        return None, {}
    ts_raw, _, rest = line.partition(" ")
    ts = parse_ts(ts_raw)
    rest = rest.strip()
    if rest.startswith("{"):
        try:
            return ts, {k: str(v) if v is not None else "null" for k, v in json.loads(rest).items()}
        except json.JSONDecodeError:
            return ts, {}
    m = BRACKET_RE.match(rest)
    if m:
        level, service, trace, event, tail = m.groups()
        d = {"level": level, "service": service, "trace_id": trace, "event": event}
        d.update(parse_kv(tail))
        return ts, d
    if rest.count(" | ") >= 4:
        parts = [p.strip() for p in rest.split(" | ")]
        d = {"level": parts[0], "service": parts[1], "trace_id": parts[2], "event": parts[3]}
        d.update(parse_kv(" ".join(parts[4:])))
        return ts, d
    m = SYSLOG_RE.match(rest)
    if m:
        node, service, trace, tail = m.groups()
        d = {"node": node, "service": service, "trace_id": trace}
        d.update(parse_kv(tail))
        return ts, d
    d = parse_kv(rest)
    if "function" in d and "service" not in d:
        d["service"] = d["function"]
    if "requestId" in d and "trace_id" not in d:
        d["trace_id"] = d["requestId"]
    if "severity" in d and "level" not in d:
        d["level"] = d["severity"]
    return ts, d


def parse_log(path: Path, evidence_id: str, cite: datetime, f: UnitFactory) -> tuple[list[Unit], list]:
    units: list[Unit] = []
    traces: "OrderedDict[str, list[tuple[datetime, dict]]]" = OrderedDict()
    for n, line in enumerate(path.read_text().splitlines()):
        ts, d = parse_line(line)
        if not d or ts is None:
            continue
        if d.get("service") in NOISE_SERVICES and "resource_id" not in d:
            continue
        # Self-contained lookup lines (system + resource + record_type + result on one line).
        if d.get("event") == "record_lookup" and "resource_id" in d:
            units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=ts,
                                system_id=d.get("system"), resource_id=d["resource_id"], rec=d,
                                category=d.get("record_type")))
            continue
        key = d.get("trace_id") or f"line{n}"
        traces.setdefault(key, []).append((ts, d))

    for trace_id, lines in traces.items():
        # Lookup keys from any line of the trace; one unit per resource seen in the trace.
        lookups = {k: v for _, d in lines for k, v in d.items() if k in LOOKUP_KEYS}
        by_res: "OrderedDict[str, tuple[datetime, dict]]" = OrderedDict()
        for ts, d in lines:
            rid = d.get("resource_id")
            if not rid or rid in {"null", "none"}:
                continue
            prev = by_res.get(rid)
            merged = dict(prev[1]) if prev else {}
            events = merged.get("events", [])
            merged.update({k: v for k, v in d.items() if k not in {"level", "instance", "pod", "region", "node"}})
            if d.get("event"):
                merged["events"] = events + [d["event"]]
            by_res[rid] = (ts, merged)
        for rid, (ts, rec) in by_res.items():
            rec = {**lookups, **rec}
            event = rec.get("event", "")
            service = rec.get("service")
            collection = "attachments" if "attachment" in event or "file" in rec else event
            if rec.get("result", "").lower() in {"hit"}:
                rec["result"] = "FOUND"
            elif rec.get("result", "").lower() in {"miss"}:
                rec["result"] = "NOT_FOUND"
            units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=ts,
                                system_id=system_for_resource(rid, service),
                                resource_id=rid, rec=rec, collection=collection))
    return units, []
