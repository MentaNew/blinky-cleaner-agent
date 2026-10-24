"""Parsers for JSON records and the plain-text handover file."""
from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path

from ..models import ABSENT, Scope, Unit
from ..normalize import parse_ts
from .common import UnitFactory

COLLECTION_SYSTEM = {
    "customer_analytics_reports": "analytics_platform",
    "customer_export_jobs": "export_service",
}


def _lookup_record(f: UnitFactory, rec: dict, evidence_id: str, cite: datetime, default_ts: datetime) -> Unit:
    """Generic lookup schema: system, resource_id, record_type, result, subject_reference/lookup_value."""
    ts = parse_ts(rec.get("recorded_at") or rec.get("observed_at")) or default_ts
    return f.make(evidence_id=evidence_id, cite_time=cite, observed_at=ts, system_id=rec.get("system"),
                  resource_id=rec["resource_id"], rec=rec, category=rec.get("record_type"))


def parse_json(path: Path, evidence_id: str, cite: datetime, f: UnitFactory) -> tuple[list[Unit], list[Scope]]:
    data = json.loads(path.read_text())
    units: list[Unit] = []
    scopes: list[Scope] = []
    top_ts = parse_ts(data.get("exported_at") or data.get("captured_at")) or cite

    if "snapshots" in data:                      # records-assurance snapshot bundle
        for snap in data["snapshots"]:
            ts = parse_ts(snap.get("captured_at")) or top_ts
            system, coll = snap["data_store"], snap.get("collection", "")
            ids = []
            for rec in snap["records"]:
                if "record_type" in rec and "result" in rec:
                    units.append(_lookup_record(f, rec, evidence_id, cite, ts))
                    continue
                ids.append(rec["resource_id"])
                units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=ts, system_id=system,
                                    resource_id=rec["resource_id"], rec=rec, collection=coll))
            if coll != "operational_record_history":
                scopes.append(Scope(evidence_id, cite, ts, system, coll, frozenset(ids)))
        return units, scopes

    if "service_exports" in data:                # service resource export
        for system, colls in data["service_exports"].items():
            for coll, recs in colls.items():
                for rec in recs:
                    ts = parse_ts(rec.get("observed_at")) or top_ts
                    if coll == "index_queries":
                        hits = (rec.get("hits") or {})
                        docs = hits.get("documents") or []
                        flat = dict(rec)
                        flat.pop("hits", None)
                        if docs:
                            for d in docs:
                                merged = {**flat, **{k: v for k, v in d.items() if k != "resource_id"}}
                                units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=ts,
                                                    system_id=system, resource_id=rec["resource_id"], rec=merged,
                                                    collection=coll))
                        else:
                            units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=ts,
                                                system_id=system, resource_id=rec["resource_id"], rec=flat,
                                                collection=coll, state=ABSENT))
                        continue
                    if coll == "profile_lookups":
                        flat = {k: v for k, v in rec.items() if k != "profile"}
                        flat.update(rec.get("profile") or {})
                        rec = flat
                    units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=ts, system_id=system,
                                        resource_id=rec["resource_id"], rec=rec, collection=coll))
        return units, scopes

    recs = data.get("records", [])
    coll = data.get("collection", "")
    for rec in recs:
        if "record_type" in rec and "result" in rec:
            units.append(_lookup_record(f, rec, evidence_id, cite, top_ts))
        else:
            system = COLLECTION_SYSTEM.get(coll)
            units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=top_ts, system_id=system,
                                resource_id=rec["resource_id"], rec=rec, collection=coll))
    return units, scopes


HANDOVER_RE = re.compile(r"^-\s*(\S+)\s*\|\s*(\S+)\s*\|\s*(\S+)\s*\|\s*(\S+)\s*\|\s*(\S+)\s*\|\s*(.+)$")


def parse_handover(path: Path, evidence_id: str, cite: datetime, f: UnitFactory) -> tuple[list[Unit], list[Scope]]:
    units = []
    for line in path.read_text().splitlines():
        m = HANDOVER_RE.match(line.strip())
        if not m:
            continue
        ts, system, rid, rtype, result, subject = m.groups()
        rec = {"recorded_at": ts, "system": system, "resource_id": rid, "record_type": rtype,
               "result": result, "subject_reference": subject.strip()}
        units.append(_lookup_record(f, rec, evidence_id, cite, cite))
    return units, []
