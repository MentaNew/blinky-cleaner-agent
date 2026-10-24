"""Parser for SQLite-compatible SQL snapshot exports.

Each table is a full snapshot of one system (and one copy: primary, read/regional/reporting/failover replica),
so besides the rows it yields a Scope: a resource of that system missing from the table is absent at that time.
"""
from __future__ import annotations

import json
import sqlite3
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from ..models import Scope, Unit
from ..normalize import parse_ts
from .common import UnitFactory

TABLE_SYSTEM = {
    "customer_profiles": "account_service",
    "customer_search_documents": "search_service",
    "customer_analytics_profiles": "analytics_platform",
    "support_records": "support_platform",
    "customer_exports": "export_service",
    "connector_subscriptions": "integration_service",
    "backup_restore_entries": "backup_service",
    "security_audit_records": "security_service",
    "customer_profiles_primary": "account_service",
    "customer_profiles_failover_replica": "account_service",
    "search_documents_primary": "search_service",
}
JSON_TABLE_COLUMNS = {"resource_id", "origin_system", "collection_name", "record_json", "updated_at"}


def parse_sql(path: Path, evidence_id: str, cite: datetime, f: UnitFactory) -> tuple[list[Unit], list[Scope]]:
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    con.executescript(path.read_text())
    tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
    scope_times = {}
    if "snapshot_scope" in tables:
        scope_times = {r["origin_system"]: parse_ts(r["captured_at"])
                       for r in con.execute("SELECT * FROM snapshot_scope")}
    units: list[Unit] = []
    scopes: list[Scope] = []
    for table in tables:
        if table == "snapshot_scope":
            continue
        rows = [dict(r) for r in con.execute(f'SELECT * FROM "{table}" ORDER BY resource_id')]
        cols = {c[1] for c in con.execute(f'PRAGMA table_info("{table}")')}
        if JSON_TABLE_COLUMNS <= cols:
            # Generic replica table: one JSON record per row, several systems per table.
            by_system: dict[str, list[str]] = defaultdict(list)
            for row in rows:
                rec = json.loads(row["record_json"])
                system = row["origin_system"]
                by_system[system].append(row["resource_id"])
                units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=cite, system_id=system,
                                    resource_id=row["resource_id"], rec=rec, collection=row["collection_name"],
                                    copy=table))
            for system, ids in by_system.items():
                scopes.append(Scope(evidence_id, cite, cite, system, table, frozenset(ids)))
            continue
        system = TABLE_SYSTEM.get(table)
        if system is None:
            continue
        ts = scope_times.get(system) or cite
        for row in rows:
            units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=ts, system_id=system,
                                resource_id=row["resource_id"], rec=row, collection=table, copy=table))
        if not scope_times or system in scope_times:
            scopes.append(Scope(evidence_id, cite, ts, system, table, frozenset(r["resource_id"] for r in rows)))
    con.close()
    return units, scopes
