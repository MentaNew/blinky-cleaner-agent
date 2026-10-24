"""Time-bounded identity profiles from user_identities.csv + user_audit_log.csv."""
from __future__ import annotations

import csv
from collections import defaultdict
from datetime import datetime

from .config import DATASET
from .models import Identity, IdentityToken
from .normalize import email_hash, norm_email, norm_phone, parse_ts

FIELD_TYPE = {"email": "email", "phone": "phone", "email_hash": "email_hash"}


def _norm(token_type: str, value: str) -> str:
    if token_type == "email":
        return norm_email(value)
    if token_type == "phone":
        return norm_phone(value)
    return value.strip().lower()


class IdentityStore:
    def __init__(self):
        self.identities: dict[str, Identity] = {}
        self.owners: dict[tuple[str, str], list[IdentityToken]] = defaultdict(list)
        self._load()

    def _load(self):
        current = {}
        with (DATASET / "user_identities.csv").open(newline="") as fh:
            for row in csv.DictReader(fh):
                current[row["user_id"]] = row
        changes = defaultdict(list)
        with (DATASET / "user_audit_log.csv").open(newline="") as fh:
            for row in csv.DictReader(fh):
                changes[row["user_id"]].append(row)

        for uid, row in current.items():
            tokens = [IdentityToken(uid, "user_id", uid, None, None)]
            if row.get("name"):
                tokens.append(IdentityToken(uid, "name", row["name"].strip().lower(), None, None))
            # Walk changes newest -> oldest to give every value its validity window.
            cur_from = {}
            for ch in sorted(changes.get(uid, []), key=lambda r: r["event_time"]):
                ttype = FIELD_TYPE.get(ch["field_name"])
                if not ttype:
                    continue
                t = parse_ts(ch["event_time"])
                tokens.append(IdentityToken(uid, ttype, _norm(ttype, ch["old_value"]),
                                            cur_from.get(ttype), t))
                cur_from[ttype] = t
                if ttype == "email":   # hash of the old email, in case only the hash was recorded somewhere
                    tokens.append(IdentityToken(uid, "email_hash", email_hash(ch["old_value"]), None, t))
            for ttype in ("email", "phone", "email_hash"):
                if row.get(ttype):
                    tokens.append(IdentityToken(uid, ttype, _norm(ttype, row[ttype]), cur_from.get(ttype), None))
            if row.get("email"):
                tokens.append(IdentityToken(uid, "email_hash", email_hash(row["email"]), cur_from.get("email"), None))
            # Deduplicate (type, norm, window).
            seen, uniq = set(), []
            for tk in tokens:
                key = (tk.token_type, tk.token_norm, tk.valid_from, tk.valid_to)
                if key not in seen:
                    seen.add(key)
                    uniq.append(tk)
            ident = Identity(uid, uniq)
            self.identities[uid] = ident
            for tk in uniq:
                self.owners[(tk.token_type, tk.token_norm)].append(tk)

    def owner_at(self, token_type: str, token_norm: str, at: datetime | None) -> str | None:
        """User who held this identifier at time `at` (falls back to the only/most recent holder)."""
        holders = self.owners.get((token_type, token_norm), [])
        if not holders:
            return None
        users = {h.user_id for h in holders}
        if len(users) == 1:
            return next(iter(users))
        if at is not None:
            for h in holders:
                if (h.valid_from is None or h.valid_from <= at) and (h.valid_to is None or at < h.valid_to):
                    return h.user_id
        return sorted(holders, key=lambda h: h.valid_to or datetime.max.replace(tzinfo=at.tzinfo if at else None))[-1].user_id

    def resolve_request(self, email: str, requested_at: datetime) -> Identity | None:
        uid = self.owner_at("email", norm_email(email), requested_at)
        return self.identities.get(uid) if uid else None
