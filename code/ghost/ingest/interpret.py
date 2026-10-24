"""Turn one raw record (a dict of fields from any evidence format) into category, state and identifier tokens.

Every parser hands records here, so the meaning of a field is decided in one place.
"""
from __future__ import annotations

import re

from ..models import (ABSENT, ACTIVE, ANONYMIZED, BLOCKED, DISABLED, IDENTIFIABLE, PRESENT,
                      REDACTED, Token)
from ..normalize import EMAIL_RE, classify_value

SYSTEM_CATEGORY = {
    "account_service": "USER_PROFILE",
    "search_service": "SEARCH_INDEX_ENTRY",
    "analytics_platform": "ANALYTICS_PROFILE",
    "export_service": "USER_EXPORT",
    "integration_service": "DATA_FLOW",
    "backup_service": "BACKUP_ARCHIVE",
    "security_service": "SECURITY_AUDIT_LOG",
    "legal_service": "LEGAL_HOLD_RECORD",
    "identity_service": "ACCOUNT_TOMBSTONE",
    "marketing_platform": "MARKETING_PROFILE",
    "cache_service": "CACHE_ENTRY",
    "email_delivery_service": "EMAIL_DELIVERY_LOG",
    "support_platform": "SUPPORT_MESSAGE",
    # Object storage in this dataset holds support-ticket attachments (bucket path support-attachments/...).
    "object_storage": "SUPPORT_ATTACHMENT",
}

RESULT_STATE = {
    "FOUND": PRESENT, "PRESENT": PRESENT, "NOT_FOUND": ABSENT, "ABSENT": ABSENT, "DELETED": ABSENT,
    "IDENTIFIABLE": IDENTIFIABLE, "ANONYMIZED": ANONYMIZED, "REDACTED": REDACTED,
    "ACTIVE": ACTIVE, "ENABLED": ACTIVE, "DISABLED": DISABLED, "BLOCKED": BLOCKED,
}

# Fields that hold direct identifiers (their non-null presence means PII is exposed).
PII_FIELDS = {
    "email", "phone", "email_hash", "full_name", "name", "display_name",
    "requester_name", "requester_email", "requester_phone", "owner_email", "owner_phone",
    "customer_email", "matched_value",
}
FREE_TEXT_FIELDS = {"message_text", "message_excerpt", "details"}
NAME_FIELDS = {"full_name", "name", "display_name", "requester_name"}


def _null(v) -> bool:
    return v is None or (isinstance(v, str) and v.strip().lower() in {"", "null", "none"})


def flatten(rec: dict, prefix: str = "") -> dict:
    out = {}
    for k, v in rec.items():
        if isinstance(v, dict):
            out.update(flatten(v, f"{prefix}{k}."))
        elif isinstance(v, list):
            for i, item in enumerate(v):
                if isinstance(item, dict):
                    out.update(flatten(item, f"{prefix}{k}.{i}."))
                else:
                    out[f"{prefix}{k}.{i}"] = item
        else:
            out[f"{prefix}{k}"] = v
    return out


def extract_tokens(rec: dict) -> list[Token]:
    """Identifiers anywhere in the record, found by value pattern; emails also found inside free text."""
    tokens: list[Token] = []
    seen = set()
    for key, value in flatten(rec).items():
        leaf = key.split(".")[-1]
        if not isinstance(value, str) or _null(value):
            continue
        hit = classify_value(value)
        if hit:
            if (hit, key) not in seen:
                seen.add((hit, key))
                tokens.append(Token(hit[0], hit[1], key))
        elif leaf in FREE_TEXT_FIELDS:
            for m in EMAIL_RE.findall(value):
                t = ("email", m.lower())
                if (t, key) not in seen:
                    seen.add((t, key))
                    tokens.append(Token("email", m.lower(), key))
            for m in re.findall(r"\buser_\d+\b", value):
                t = ("user_id", m)
                if (t, key) not in seen:
                    seen.add((t, key))
                    tokens.append(Token("user_id", m, key))
        if leaf in NAME_FIELDS and not _null(value):
            tokens.append(Token("name", value.strip().lower(), key))
    return tokens


def has_direct_pii(rec: dict) -> bool:
    for key, value in flatten(rec).items():
        leaf = key.split(".")[-1]
        if leaf in PII_FIELDS and not _null(value):
            return True
        if leaf in FREE_TEXT_FIELDS and isinstance(value, str) and EMAIL_RE.search(value):
            return True
    return False


def _truthy(v) -> bool | None:
    if v is None:
        return None
    if isinstance(v, bool):
        return v
    s = str(v).strip().lower()
    if s in {"1", "true", "yes", "enabled"}:
        return True
    if s in {"0", "false", "no", "disabled"}:
        return False
    return None


def category_for(system_id: str, rec: dict, collection: str = "") -> str | None:
    rt = rec.get("record_type")
    if isinstance(rt, str) and rt.isupper():
        return rt
    # Contact-index lookups (keyed by an email or hash, e.g. legacy_contact_index) are secondary identifiers,
    # whatever system holds them (samples case_10, case_12).
    events = [str(rec.get("event", ""))] + [str(e) for e in rec.get("events", [])]
    if any(e.startswith("contact_") for e in events) or "contact_index" in str(rec.get("source", "")):
        return "SECONDARY_IDENTIFIER"
    if system_id == "support_platform":
        if "attachment" in collection or "file_name" in rec or "storage_class" in rec:
            return "SUPPORT_ATTACHMENT"
        return "SUPPORT_MESSAGE"
    return SYSTEM_CATEGORY.get(system_id)


def state_for(system_id: str, category: str | None, rec: dict) -> str | None:
    """State proven by a record that exists in a snapshot or lookup result."""
    res = rec.get("result")
    if isinstance(res, str) and res.upper() in RESULT_STATE:
        return RESULT_STATE[res.upper()]
    # Explicit lookup misses.
    if str(rec.get("status_code", "")) == "404" or str(rec.get("http_status", "")) == "404":
        return ABSENT
    if str(rec.get("rows", "")) == "0":
        return ABSENT
    if category == "DATA_FLOW":
        t = _truthy(rec.get("enabled"))
        return None if t is None else (ACTIVE if t else DISABLED)
    if category == "BACKUP_ARCHIVE":
        if "eligible" in rec or "deletion_block" in rec:   # restore-candidate evaluation in logs
            eligible = _truthy(rec.get("eligible"))
            blocked = _truthy(rec.get("deletion_block"))
            if eligible is None and blocked is None:
                return None
            return ACTIVE if (eligible and not blocked) else BLOCKED
        t = _truthy(rec.get("restore_allowed"))
        return None if t is None else (ACTIVE if t else BLOCKED)
    if category in {"ANALYTICS_PROFILE", "PRODUCT_TELEMETRY"}:
        return IDENTIFIABLE if has_direct_pii(rec) else ANONYMIZED
    if category in {"SUPPORT_MESSAGE", "EMAIL_DELIVERY_LOG", "ACCOUNT_TOMBSTONE"}:
        return IDENTIFIABLE if has_direct_pii(rec) else REDACTED
    return PRESENT
