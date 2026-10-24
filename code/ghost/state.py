"""State of a resource at audit_at, from evidence only (activity claims never prove state).

Rule v2:
- Absence by omission (a full snapshot without the row) is used only for account profiles; snapshot
  bundles are not complete for other systems (sample case_15: security record missing from a bundle but present).
- Replica drift: among observations made after the request was submitted, take each copy's latest observation;
  if any copy still holds the record, it is present (sample case_05: failover replica still has the profile
  after the primary was emptied). Without post-request observations, the latest observation wins.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from .index import Corpus
from .linker import visible
from .models import ABSENT, STATE, Scope, Unit

PRIORITY = {"IDENTIFIABLE": 5, "PRESENT": 4, "ACTIVE": 4, "REDACTED": 3, "ANONYMIZED": 3,
            "DISABLED": 2, "BLOCKED": 2, "ABSENT": 1}


@dataclass
class Observation:
    observed_at: datetime
    state: str
    category: str | None
    evidence_id: str
    explicit: bool
    copy: str
    system_id: str


def observations(resource_id: str, system_id: str, corpus: Corpus, audit_at: datetime) -> list[Observation]:
    obs = []
    for u in corpus.by_resource.get(resource_id, []):
        if u.kind == STATE and u.state and visible(u, audit_at):
            obs.append(Observation(u.observed_at, u.state, u.category, u.evidence_id, True, u.copy, u.system_id))
    # Copies that held this record in some snapshot: only there can omission mean "removed".
    held_in = {s.copy: s.observed_at for s in corpus.scopes if resource_id in s.resource_ids}
    for s in corpus.scopes:
        if s.system_id != system_id or s.cite_time > audit_at or s.observed_at > audit_at \
                or resource_id in s.resource_ids:
            continue
        disappeared = s.copy in held_in and held_in[s.copy] < s.observed_at
        if system_id in SCOPE_SYSTEMS or disappeared:
            obs.append(Observation(s.observed_at, ABSENT, None, s.evidence_id, False, s.copy, s.system_id))
    return obs


# Snapshots are partial selections, so a missing row proves nothing by itself. Two exceptions:
# account profiles (samples case_01 / case_31 cite an empty account snapshot as proof of deletion), and any
# copy that held the record in an earlier snapshot and no longer does (the record disappeared from that copy).
SCOPE_SYSTEMS = {"account_service"}


def _latest(obs: list[Observation]) -> Observation:
    latest = max(o.observed_at for o in obs)
    at_latest = [o for o in obs if o.observed_at == latest]
    return max(at_latest, key=lambda o: (o.explicit, PRIORITY.get(o.state, 0), o.evidence_id))


def resolve(obs: list[Observation], requested_at: datetime | None = None) -> Observation | None:
    if not obs:
        return None
    after = [o for o in obs if requested_at and o.observed_at >= requested_at]
    if not after:
        best = _latest(obs)
        return _cite_absence(obs) if best.state == ABSENT else best
    per_copy: dict[str, list[Observation]] = {}
    for o in after:
        per_copy.setdefault(o.copy, []).append(o)
    heads = [_latest(v) for v in per_copy.values()]
    holding = [o for o in heads if o.state != ABSENT]
    if holding:
        return _latest(holding)
    return _cite_absence(after)


def _cite_absence(obs: list[Observation]) -> Observation:
    """For an absent record, cite the latest explicit absence (a lookup that returned nothing) rather than a
    later snapshot that merely omits it (samples case_21/25/27/28 cite the explicit 404 lookup)."""
    last_present = max((o.observed_at for o in obs if o.state != ABSENT), default=None)
    explicit = [o for o in obs if o.explicit and o.state == ABSENT
                and (last_present is None or o.observed_at > last_present)]
    return _latest(explicit) if explicit else _latest(obs)


def recreation_after(resource_id: str, best: Observation, corpus: Corpus, audit_at: datetime) -> Observation | None:
    """Recreation after deletion (user-flagged rule): the record was proven absent, then an active connector or
    a restore job repopulated it before audit_at, with no later evidence either way. The repopulation event is
    then the latest fact about the record, so it counts as present and the activity row is cited.
    In this dataset every repopulated record also has later file evidence, so this rule is a guardrail."""
    if best.state != ABSENT:
        return None
    events = [u for u in corpus.by_token.get(("resource", resource_id), [])
              if u.evidence_id.startswith("activity_") and "repopulated" in str(u.fields.get("details", ""))
              and best.observed_at < u.observed_at <= audit_at]
    if not events:
        return None
    ev = max(events, key=lambda u: u.observed_at)
    return Observation(ev.observed_at, "PRESENT", None, ev.evidence_id, True, "recreated", best.system_id)


def system_of(resource_id: str, corpus: Corpus) -> str | None:
    systems = [u.system_id for u in corpus.by_resource.get(resource_id, []) if u.system_id != "unknown"]
    return max(set(systems), key=systems.count) if systems else None


def category_of(resource_id: str, corpus: Corpus, audit_at: datetime) -> str | None:
    cats = [u.category for u in corpus.by_resource.get(resource_id, []) if u.category and visible(u, audit_at)]
    if cats:
        return max(sorted(set(cats)), key=cats.count)
    # Known only from activity rows (no category): fall back to the system's default category.
    from .ingest.interpret import SYSTEM_CATEGORY
    return SYSTEM_CATEGORY.get(system_of(resource_id, corpus) or "")
