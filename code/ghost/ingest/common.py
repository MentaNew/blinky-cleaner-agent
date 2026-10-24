"""Helpers shared by parsers: building units from raw records."""
from __future__ import annotations

import re
from datetime import datetime

from ..models import Token, Unit
from .interpret import category_for, extract_tokens, state_for

RESOURCE_PREFIX_SYSTEM = [
    ("audit_record_", "security_service"),
    ("data_flow_", "integration_service"),
    ("email_delivery_", "email_delivery_service"),
    ("tombstone_", "identity_service"),
    ("account_", "account_service"),
    ("search_", "search_service"),
    ("analytics_", "analytics_platform"),
    ("support_", "support_platform"),
    ("export_", "export_service"),
    ("backup_", "backup_service"),
    ("cache_", "cache_service"),
    ("marketing_", "marketing_platform"),
    ("telemetry_", "product_telemetry"),
    ("legal_", "legal_service"),
    ("object_", "object_storage"),
]
RESOURCE_RE = re.compile(r"\b(?:audit_record|data_flow|email_delivery|tombstone|account|search|analytics|support|"
                         r"export|backup|cache|marketing|telemetry|legal_hold|legal|object)_\d+\b")


def system_for_resource(resource_id: str, fallback: str | None = None) -> str | None:
    for prefix, system in RESOURCE_PREFIX_SYSTEM:
        if resource_id.startswith(prefix):
            return system
    return fallback


def resource_refs(rec: dict, own: str) -> list[Token]:
    """Other resource ids mentioned in the record (join keys, e.g. a search doc's source account)."""
    out, seen = [], set()
    for key, value in rec.items():
        # Free text (screenshot notes, document text, message bodies) mentions neighbouring records; it is not a
        # join key (a screenshot note listing other customers' archives linked them to the requester).
        if key in {"notes", "document_text", "message_text", "message_excerpt"}:
            continue
        if key == "details" and "activity_id" not in rec:
            continue
        if isinstance(value, str):
            for m in RESOURCE_RE.findall(value):
                if m != own and m not in seen:
                    seen.add(m)
                    out.append(Token("resource", m, key))
    return out


class UnitFactory:
    """Numbers units per evidence item so unit ids are stable across runs."""

    def __init__(self):
        self.counts: dict[str, int] = {}

    def make(self, *, evidence_id: str, cite_time: datetime, observed_at: datetime, system_id: str | None,
             resource_id: str, rec: dict, collection: str = "", copy: str = "primary",
             category: str | None = None, state: str | None = None, kind: str = "state") -> Unit:
        system_id = system_id or system_for_resource(resource_id) or "unknown"
        cat = category or category_for(system_id, rec, collection)
        st = state if state is not None else state_for(system_id, cat, rec)
        n = self.counts.get(evidence_id, 0) + 1
        self.counts[evidence_id] = n
        tokens = extract_tokens(rec) + resource_refs(rec, resource_id)
        return Unit(unit_id=f"{evidence_id}#{n}", evidence_id=evidence_id, cite_time=cite_time,
                    observed_at=observed_at, system_id=system_id, resource_id=resource_id,
                    category=cat, state=st, kind=kind, copy=copy, tokens=tokens, fields=rec)
