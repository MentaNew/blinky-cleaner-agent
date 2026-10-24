"""system_activity.csv rows as units.

Kinds:
- state: status checks that observe the current state (CHECK_DATA_FLOW, CHECK_RESTORE_ACCESS).
- flow:  events that copy or recreate data (connector repopulation, restore jobs, syncs, indexing, exports).
- link:  data-catalog rows that tie a resource to a person.
- claim: workflow actions whose reported_result is only a claim (DELETE/REDACT/ANONYMIZE/...).
"""
from __future__ import annotations

import csv
from pathlib import Path

from ..models import ACTIVE, CLAIM, FLOW, STATE, Unit
from ..normalize import parse_ts
from .common import UnitFactory, system_for_resource

FLOW_EVENTS = {"SYNC_RECORD", "INDEX_RECORD", "CREATE_EXPORT", "RESTORE_BACKUP", "REFRESH_CACHE",
               "UPDATE_RECORD", "SEND_EMAIL"}


def parse_activity(path: Path, f: UnitFactory) -> list[Unit]:
    units = []
    with path.open(newline="") as fh:
        for row in csv.DictReader(fh):
            ts = parse_ts(row["event_time"])
            et = row["event_type"]
            rid = row["resource_id"]
            details = row["details"]
            rec = dict(row)
            state, category, kind = None, None, CLAIM
            if et == "CHECK_DATA_FLOW" and "remains enabled" in details:
                state, category, kind = ACTIVE, "DATA_FLOW", STATE
            elif et == "CHECK_RESTORE_ACCESS" and "can still be restored" in details:
                state, category, kind = ACTIVE, "BACKUP_ARCHIVE", STATE
            elif et == "LINK_RESOURCE_IDENTITY":
                kind = "link"
            elif et in FLOW_EVENTS:
                kind = FLOW
            system = system_for_resource(rid, row["target_system"])
            u = f.make(evidence_id=row["activity_id"], cite_time=ts, observed_at=ts, system_id=system,
                       resource_id=rid, rec=rec, category=category, state=state, kind=kind)
            if kind == CLAIM or kind == FLOW or kind == "link":
                u.state = state  # never infer state from a claim
                if category is None:
                    u.category = None
            units.append(u)
    return units
