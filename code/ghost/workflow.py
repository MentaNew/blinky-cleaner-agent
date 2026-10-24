"""Workflow attribution: tie deletion-worker activity rows to cases when no identifier links them.

Observed in the data (see docs/STATUS_LOG.md):
- The case's account delete ("submitted primary profile ...") happens within about -1.3h..+0.2h of reported_at.
- Its reported_result matches the case's reported_status (COMPLETE->SUCCESS, PARTIALLY_COMPLETE->PARTIAL,
  NOT_STARTED->FAILED).
- Downstream actions of the same run follow within about -0.6h..+2.1h of reported_at.
Cases run in overlapping batches with decoy rows, so attribution is solved for all cases together:
evidence-linked pairs are fixed first, then cases with a single remaining candidate are assigned and removed
from the others (elimination). Anything still ambiguous is left unassigned and flagged, never guessed.
"""
from __future__ import annotations

import csv
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from .config import DATASET
from .ingest.common import system_for_resource
from .normalize import parse_ts

STATUS_RESULT = {"COMPLETE": "SUCCESS", "PARTIALLY_COMPLETE": "PARTIAL", "NOT_STARTED": "FAILED"}
ANCHOR_WINDOW = (timedelta(hours=-1.35), timedelta(hours=0.25))
DOWNSTREAM_WINDOW = (timedelta(hours=-0.65), timedelta(hours=2.15))


@dataclass
class Row:
    activity_id: str
    time: datetime
    event_type: str
    target_system: str
    resource_id: str
    result: str
    details: str

    @property
    def is_anchor(self) -> bool:
        return self.event_type == "DELETE_RECORD" and self.target_system == "account_service"


@dataclass
class Attribution:
    resources: dict = field(default_factory=lambda: defaultdict(dict))   # case_id -> {resource_id: activity_id}
    ambiguous: dict = field(default_factory=lambda: defaultdict(list))   # case_id -> [resource_id]
    anchor_owner: dict = field(default_factory=dict)                      # account resource_id -> case_id
    tie_broken: set = field(default_factory=set)                          # cases assigned by timing only
    pruned: set = field(default_factory=set)                              # downstream rows resolved by pruning


def load_rows() -> list[Row]:
    rows = []
    with (DATASET / "system_activity.csv").open(newline="") as fh:
        for r in csv.DictReader(fh):
            if r["source_system"] != "deletion_worker":
                continue
            rows.append(Row(r["activity_id"], parse_ts(r["event_time"]), r["event_type"], r["target_system"],
                            r["resource_id"], r["reported_result"], r["details"]))
    return rows


# Mean hours from requested_at to the account delete, by whole days between requested_at and reported_at.
# Learned from the 32 public samples (scratch analysis logged in docs/STATUS_LOG.md).
LAG_HOURS = {1: 23.05, 2: 46.85, 3: 71.10}
TIE_MARGIN_H = 0.15
MAX_RESIDUAL_H = 0.4


def _lag_residual(t: datetime, req: dict) -> float | None:
    q, rp = parse_ts(req["requested_at"]), parse_ts(req["reported_at"])
    days = round((rp - q).total_seconds() / 86400)
    if days not in LAG_HOURS or abs((rp - q).total_seconds() / 86400 - days) > 0.01:
        return None
    return abs((t - q).total_seconds() / 3600 - LAG_HOURS[days])


def _in(t: datetime, ref: datetime, window) -> bool:
    return ref + window[0] <= t <= ref + window[1]


def _assign(candidates: dict[str, set], fixed: dict[str, str]) -> tuple[dict[str, str], set]:
    """candidates: item -> set(case_ids). fixed: item -> case_id (from evidence).
    Returns item -> case_id for resolved items, and the set of ambiguous items."""
    owner = dict(fixed)
    pending = {k: set(v) for k, v in candidates.items() if k not in owner}
    # Each case owns at most one anchor: handled by the caller for anchors; for downstream items we only use
    # item-side uniqueness (one case per item).
    changed = True
    while changed:
        changed = False
        for item, cases in list(pending.items()):
            if len(cases) == 1:
                owner[item] = next(iter(cases))
                del pending[item]
                changed = True
    return owner, set(pending)


def attribute(requests: list[dict], evidence_links: dict[str, set], foreign=None) -> Attribution:
    """requests: all known requests (evaluation + samples). evidence_links: case_id -> resource_ids linked by
    evidence visible at that case's audit_at. foreign(case_id, resource_id) is True when evidence visible at that
    case's audit_at ties the resource to a different person (requester or not): such pairs are never candidates."""
    foreign = foreign or (lambda c, r: False)
    rows = load_rows()
    att = Attribution()
    by_case = {r["case_id"]: r for r in requests}
    rep = {cid: parse_ts(r["reported_at"]) for cid, r in by_case.items()}
    want = {cid: STATUS_RESULT.get(r["reported_status"]) for cid, r in by_case.items()}

    # ---- anchors: one account delete per case (bipartite, solved by fixing + elimination) ----
    anchors = [r for r in rows if r.is_anchor]
    cand: dict[str, set] = defaultdict(set)       # anchor activity -> cases
    case_cand: dict[str, set] = defaultdict(set)  # case -> anchor activities
    for row in anchors:
        for cid in by_case:
            if _in(row.time, rep[cid], ANCHOR_WINDOW) and row.result == want[cid] \
                    and not foreign(cid, row.resource_id):
                cand[row.activity_id].add(cid)
                case_cand[cid].add(row.activity_id)
    row_by_id = {r.activity_id: r for r in rows}
    fixed: dict[str, str] = {}
    for aid, cases in cand.items():
        rid = row_by_id[aid].resource_id
        linked = [c for c in cases if rid in evidence_links.get(c, set())]
        if len(linked) == 1:
            fixed[aid] = linked[0]
    # Evidence also rules out anchors linked to a different case.
    for aid in list(cand):
        rid = row_by_id[aid].resource_id
        others = {c for c, links in evidence_links.items() if rid in links}
        if others and aid not in fixed:
            cand[aid] = cand[aid] & others
    assigned: dict[str, str] = {}   # anchor activity -> case
    taken: set = set()
    for aid, cid in fixed.items():
        assigned[aid] = cid
        taken.add(cid)
    changed = True
    while changed:
        changed = False
        for aid, cases in cand.items():
            if aid in assigned:
                continue
            live = {c for c in cases if c not in taken}
            if len(live) == 1:
                cid = next(iter(live))
                # the case must not have another live anchor that only it can take
                assigned[aid] = cid
                taken.add(cid)
                changed = True
        for cid, aids in case_cand.items():
            if cid in taken:
                continue
            live = {a for a in aids if a not in assigned and cid in cand[a]}
            if len(live) == 1:
                aid = next(iter(live))
                if len({c for c in cand[aid] if c not in taken}) == 1:
                    continue  # handled above next round
                # single option for this case but shared with others: leave ambiguous
    # Timing tie-break for anchors still shared by several cases: the delete lag after requested_at depends on
    # how many days the case took (learned from the public samples: LAG_HOURS). Assign only with a clear margin.
    progress = True
    while progress:
        progress = False
        for aid, cases in cand.items():
            if aid in assigned:
                continue
            live = sorted(c for c in cases if c not in taken)
            if len(live) < 2:
                continue
            t = row_by_id[aid].time
            scored = sorted((_lag_residual(t, by_case[c]), c) for c in live)
            if scored[0][0] is not None and scored[1][0] is not None and scored[1][0] - scored[0][0] >= TIE_MARGIN_H \
                    and scored[0][0] <= MAX_RESIDUAL_H:
                cid = scored[0][1]
                # the chosen case must also prefer this anchor over its other live anchors
                others = [a for a in case_cand[cid] if a != aid and a not in assigned and cid in cand[a]]
                mine = _lag_residual(t, by_case[cid])
                if all((_lag_residual(row_by_id[o].time, by_case[cid]) or 99) - mine >= TIE_MARGIN_H for o in others):
                    assigned[aid] = cid
                    taken.add(cid)
                    att.tie_broken.add(cid)
                    progress = True
    anchor_time: dict[str, datetime] = {}
    for aid, cid in assigned.items():
        row = row_by_id[aid]
        att.resources[cid][row.resource_id] = aid
        att.anchor_owner[row.resource_id] = cid
        anchor_time[cid] = row.time
    for cid in by_case:
        if cid not in taken and case_cand.get(cid):
            att.ambiguous[cid].extend(sorted(row_by_id[a].resource_id for a in case_cand[cid]))

    # ---- downstream rows: each resource belongs to at most one case ----
    down = [r for r in rows if not r.is_anchor]
    dcand: dict[str, set] = defaultdict(set)
    for row in down:
        for cid in by_case:
            if _in(row.time, rep[cid], DOWNSTREAM_WINDOW) and (cid not in anchor_time or row.time >= anchor_time[cid]) \
                    and not foreign(cid, row.resource_id):
                dcand[row.resource_id].add(cid)
    dfixed = {}
    for rid, cases in dcand.items():
        linked = {c for c, links in evidence_links.items() if rid in links}
        if linked:
            inside = linked & cases
            if len(inside) == 1:
                dfixed[rid] = next(iter(inside))
            dcand[rid] = inside
    owner, amb = _assign(dcand, dfixed)
    # Structural pruning: a case holds at most one resource per system (true for all 32 public samples, every
    # system). A case that already has a resource of this system (from evidence or from attribution) cannot take a
    # second one, so it leaves the candidate set; a single remaining candidate gets the row. Repeat to a fixpoint.
    def has_system(cid: str, rid: str) -> bool:
        system = system_for_resource(rid)
        mine = set(evidence_links.get(cid, set())) | {r for r, c in owner.items() if c == cid}
        return any(r != rid and system_for_resource(r) == system for r in mine)
    changed = True
    while changed and amb:
        changed = False
        for rid in sorted(amb):
            live = {c for c in dcand[rid] if not has_system(c, rid)}
            if len(live) == 1:
                owner[rid] = next(iter(live))
                amb.discard(rid)
                att.pruned.add(rid)
                changed = True
            elif live and live != dcand[rid]:
                dcand[rid] = live
    first_row = {}
    for row in down:
        first_row.setdefault(row.resource_id, row.activity_id)
    for rid, cid in owner.items():
        att.resources[cid][rid] = first_row[rid]
    for rid in amb:
        for cid in dcand[rid]:
            att.ambiguous[cid].append(rid)
    return att
