"""Identifier normalization. Exact matching only: no fuzzy rules, because the data has near-duplicate decoys."""
from __future__ import annotations

import hashlib
import re
from datetime import datetime, timezone

import phonenumbers

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
USER_ID_RE = re.compile(r"^user_\d+$")
HASH_RE = re.compile(r"^[0-9a-f]{64}$")
PHONE_RE = re.compile(r"^\+[\d\s().\-]{6,}$")


def norm_email(value: str) -> str:
    return value.strip().lower()


def email_hash(email: str) -> str:
    return hashlib.sha256(norm_email(email).encode()).hexdigest()


def norm_phone(value: str) -> str:
    """E.164 when parseable, otherwise '+' followed by the digits."""
    raw = value.strip()
    try:
        num = phonenumbers.parse(raw, None)
        return phonenumbers.format_number(num, phonenumbers.PhoneNumberFormat.E164)
    except phonenumbers.NumberParseException:
        return "+" + re.sub(r"\D", "", raw)


def classify_value(value) -> tuple[str, str] | None:
    """Return (token_type, token_norm) when a scalar value looks like a personal identifier."""
    if not isinstance(value, str):
        return None
    v = value.strip()
    if not v or v.lower() in {"null", "none", "no direct identifier"}:
        return None
    if USER_ID_RE.match(v):
        return ("user_id", v)
    if HASH_RE.match(v.lower()):
        return ("email_hash", v.lower())
    if "@" in v and EMAIL_RE.fullmatch(v):
        return ("email", norm_email(v))
    if PHONE_RE.match(v):
        return ("phone", norm_phone(v))
    return None


def parse_ts(value: str | None) -> datetime | None:
    if not value:
        return None
    v = value.strip().replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(v)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt
