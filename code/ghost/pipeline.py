"""Per-request pipeline: classify -> identity -> link -> state -> policy -> steps -> validate."""
from __future__ import annotations

import csv
from datetime import datetime, timezone
import json
from dataclasses import dataclass, field

from .config import DATASET
from .identity import IdentityStore
from .index import Corpus
from .corpus_text import build_text_corpus
from .linker import link, visible
from .llm.classify import keyword_classify
from .models import Assessment
from .normalize import parse_ts
from .policy import compliant, target_for
from .ingest.interpret import category_for
from .state import category_of, observations, recreation_after, resolve, system_of
from .workflow import attribute
from .steps import build_steps
from .validate import validate_row


@dataclass
class CaseResult:
    case_id: str
    status: str
    steps: list
    assessments: list = field(default_factory=list)
    flags: list = field(default_factory=list)
    errors: list = field(default_factory=list)

    def steps_json(self) -> str:
        return json.dumps([s.to_dict() for s in self.steps], separators=(",", ":"), sort_keys=True,
                          ensure_ascii=False)


def load_requests(path) -> list[dict]:
    with open(path, newline="") as fh:
        return list(csv.DictReader(fh))


def evidence_times(corpus: Corpus) -> dict:
    times = {fid: parse_ts(row["captured_at"]) for fid, row in corpus.manifest.items()}
    with (DATASET / "system_activity.csv").open(newline="") as fh:
        for r in csv.DictReader(fh):
            times[r["activity_id"]] = parse_ts(r["event_time"])
    with (DATASET / "user_audit_log.csv").open(newline="") as fh:
        for r in csv.DictReader(fh):
            times[r["audit_id"]] = parse_ts(r["event_time"])
    return times


# Workflow action -> required treatment, used when a resource is known only from the deletion workflow.
ACTION_TARGET = {"DELETE_RECORD": "DELETE", "REDACT_RECORD": "REDACT", "ANONYMIZE_RECORD": "ANONYMIZE",
                 "DISABLE_DATA_FLOW": "DISABLE", "CHECK_DATA_FLOW": "DISABLE", "BLOCK_RESTORE": "BLOCK",
                 "CHECK_RESTORE_ACCESS": "BLOCK", "RETAIN_RECORD": "RETAIN"}
ACTION_CATEGORY = {("support_platform", "DELETE_RECORD"): "SUPPORT_ATTACHMENT",
                   ("support_platform", "REDACT_RECORD"): "SUPPORT_MESSAGE"}


class Pipeline:
    def __init__(self, corpus: Corpus, store: IdentityStore | None = None, classifier=None,
                 all_requests: list[dict] | None = None):
        self.corpus = corpus
        self.store = store or IdentityStore()
        self.classify = classifier or keyword_classify
        self.ev_times = evidence_times(corpus)
        self.texts = build_text_corpus(corpus)      # full searchable corpus for the investigator
        self.activity = {u.evidence_id: u for u in corpus.units if u.evidence_id.startswith("activity_")}
        reqs = all_requests if all_requests is not None else (
            load_requests(DATASET / "deletion_requests.csv") + load_requests(DATASET / "sample_deletion_requests.csv"))
        # Investigator corrections, accepted by code only (see llm/investigator.py): case_id -> set / bool
        self.extra_resources: dict = {}
        self.removed_resources: dict = {}
        self.class_override: dict = {}
        self.links = {}
        for r in reqs:
            ident = self.store.resolve_request(r["email"], parse_ts(r["requested_at"]))
            self.links[r["case_id"]] = link(ident, corpus, self.store, parse_ts(r["audit_at"])) if ident else None
        self.case_user = {}
        self.case_audit = {}
        for r in reqs:
            ident = self.store.resolve_request(r["email"], parse_ts(r["requested_at"]))
            self.case_user[r["case_id"]] = ident.user_id if ident else None
            self.case_audit[r["case_id"]] = parse_ts(r["audit_at"])
        self.windows_by_user: dict = {}     # user_id -> [(case_id, requested_at, audit_at)]
        for r in reqs:
            uid = self.case_user.get(r["case_id"])
            if uid:
                self.windows_by_user.setdefault(uid, []).append(
                    (r["case_id"], parse_ts(r["requested_at"]), parse_ts(r["audit_at"])))
        self._owners = self._resource_owners()
        # Option B (user decision): account OWNERSHIP is a fixed fact, so evidence of any date may tie an account id
        # to its owner. State and citations still use only evidence captured at or before audit_at.
        self.owned_accounts, self.owned_retained = self._owned_resources(reqs)
        evidence_links = {c: (set(l.resources) if l else set()) | self.owned_accounts.get(c, set())
                          | self.owned_retained.get(c, set()) for c, l in self.links.items()}
        self.attribution = attribute(reqs, evidence_links, foreign=self._foreign)

    def _resource_owners(self) -> dict:
        """resource_id -> [(cite_time, user_id)] for every identifier in the evidence, attributed at its time."""
        owners = {}
        for u in self.corpus.units:
            for t in u.tokens:
                if t.token_type in {"email", "phone", "email_hash", "user_id"}:
                    uid = self.store.owner_at(t.token_type, t.token_norm, u.observed_at)
                    if uid:
                        owners.setdefault(u.resource_id, []).append((u.cite_time, uid))
        return owners

    def _owned_resources(self, reqs) -> tuple[dict, dict]:
        """Ownership is a fixed fact, so evidence of any date may tie an ACCOUNT or a retained SECURITY AUDIT
        record to its owner (user decisions: option B, then its extension). State and citations still use only
        evidence captured at or before audit_at. A retained record must have been observed (its own timestamp) at or
        before audit_at, so a record created after the audit never enters an earlier request."""
        far = datetime(9999, 1, 1, tzinfo=timezone.utc)
        accounts, retained = {}, {}
        for r in reqs:
            ident = self.store.resolve_request(r["email"], parse_ts(r["requested_at"]))
            if not ident:
                continue
            audit = parse_ts(r["audit_at"])
            anytime = link(ident, self.corpus, self.store, far)
            ok = [rid for rid in anytime.resources if rid not in anytime.conflicts]
            accounts[r["case_id"]] = {rid for rid in ok if rid.startswith("account_")
                                      and system_of(rid, self.corpus) == "account_service"}
            retained[r["case_id"]] = {rid for rid in ok if system_of(rid, self.corpus) == "security_service"
                                      and any(u.observed_at <= audit for u in self.corpus.by_resource.get(rid, []))}
        return accounts, retained

    def _foreign(self, case_id: str, resource_id: str) -> bool:
        me, audit = self.case_user.get(case_id), self.case_audit.get(case_id)
        return any(uid != me for t, uid in self._owners.get(resource_id, []) if t <= audit)

    def _target_from_workflow(self, system: str, activity_id: str) -> tuple[str | None, str | None]:
        u = self.activity.get(activity_id)
        et = u.fields.get("event_type") if u else None
        category = ACTION_CATEGORY.get((system, et)) or category_for(system, {}, "")
        return category, ACTION_TARGET.get(et)

    def assess(self, case_id: str, identity, audit_at, requested_at=None) -> tuple[list[Assessment], list[str]]:
        flags = []
        links = self.links.get(case_id) or link(identity, self.corpus, self.store, audit_at)
        attributed = self.attribution.resources.get(case_id, {})
        extras = self.extra_resources.get(case_id, set())
        # Accounts / audit records added by a verified investigator proof chain are treated like owned ones.
        owned = self.owned_accounts.get(case_id, set()) | {x for x in extras if x.startswith("account_")}
        owned_ret = self.owned_retained.get(case_id, set()) | {x for x in extras if x.startswith("audit_record_")}
        resources = (set(links.resources) | set(attributed) | owned | owned_ret
                     | self.extra_resources.get(case_id, set())) \
            - self.removed_resources.get(case_id, set())
        # An account tied by the workflow to another case (e.g. an older closed account) is not this request's.
        own_anchor = any(r.startswith("account_") for r in attributed)
        out = []
        for rid in sorted(resources):
            if own_anchor and rid not in attributed and self.attribution.anchor_owner.get(rid, case_id) != case_id:
                flags.append(f"other_case_account:{rid}")
                continue
            system = system_of(rid, self.corpus)
            if system is None:
                flags.append(f"no_system:{rid}")
                continue
            obs = observations(rid, system, self.corpus, audit_at)
            best = resolve(obs, requested_at)
            if best is None and rid in owned and rid not in attributed and rid not in links.resources:
                # Owned account with no evidence before audit_at: a future VERIFY_RECORD_ABSENT (INCOMPLETE cases
                # only), but only when it is the case's sole account, so a person's LATER account never leaks
                # into an older request.
                other_accounts = {x for x in resources if x.startswith("account_") and x != rid}
                if other_accounts:
                    flags.append(f"owned_account_not_this_request:{rid}")
                    continue
                out.append(Assessment(system, rid, "USER_PROFILE", None, "DELETE", "", None,
                                      flags=["owned_account_no_state_evidence"]))
                continue
            if best is None and rid in owned_ret and rid not in links.resources:
                # Retained audit record owned by this person, no evidence before audit_at: future
                # VERIFY_RECORD_PRESENT in INCOMPLETE cases (empty evidence); omitted in COMPLETE cases (not citable).
                out.append(Assessment(system, rid, "SECURITY_AUDIT_LOG", None, "RETAIN", "", None,
                                      flags=["owned_retained_no_state_evidence"]))
                continue
            if best is None:
                if rid in attributed:   # known only from the workflow: future verification, no finding
                    category, target = self._target_from_workflow(system, attributed[rid])
                    if target:
                        out.append(Assessment(system, rid, category or "", None, target, "", None,
                                              flags=["workflow_only"]))
                        continue
                flags.append(f"no_state_evidence:{rid}")
                continue
            if own_anchor and rid.startswith("account_") and rid not in attributed and best.state == "ABSENT" \
                    and requested_at and best.observed_at < requested_at:
                # An older account of the same person that was already gone before this request.
                flags.append(f"earlier_account:{rid}")
                continue
            if self._gone_before_request(obs, best, requested_at):
                # Explicitly proven absent before this request and not seen since: an earlier deletion, not part of
                # this request (sample case_17: account_6523 was a 404 on 03-10, request made 08-19).
                flags.append(f"gone_before_request:{rid}")
                continue
            recreated = recreation_after(rid, best, self.corpus, audit_at)
            if recreated:
                flags.append(f"recreated_after_deletion:{rid}:{recreated.evidence_id}")
                best = recreated
            category = best.category or category_of(rid, self.corpus, audit_at)
            target = target_for(category) if category else None
            if target is None:
                flags.append(f"no_rule:{rid}:{category}")
                continue
            foreign = self._content_names_someone_else(rid, identity, audit_at)
            if foreign:
                # Content beats claims: the record itself shows only another person's email/phone (none of this
                # person's identifiers), so a catalog/workflow link to this person is not trusted (eval case_63:
                # marketing_001 shows Soo-jin Park, sj.park@naver.com; only catalog row activity_4008 says Kwame).
                flags.append(f"identity_conflict:{rid}:record_shows:{foreign}")
                continue
            a = Assessment(system, rid, category, best.state, target, best.evidence_id,
                           compliant(target, best.state))
            basis = next((u.fields.get("state_basis") for u in self.corpus.by_resource.get(rid, [])
                          if u.evidence_id == best.evidence_id and u.fields.get("state_basis")), None)
            if basis and not basis.startswith("explicit"):
                a.flags.append(f"state_basis:{basis}")
                flags.append(f"state_basis:{rid}:{basis}")
            if rid in attributed and rid not in links.resources:
                a.flags.append("workflow_attributed")
            if rid in links.conflicts:
                a.flags.append("identity_conflict:" + ",".join(sorted(links.conflicts[rid])))
                flags.append(f"identity_conflict:{rid}")
            out.append(a)
        out = self._drop_earlier_request_evidence(case_id, identity.user_id, requested_at, out, flags)
        if case_id in self.attribution.ambiguous:
            flags.append("workflow_ambiguous:" + ",".join(sorted(set(self.attribution.ambiguous[case_id]))))
        if case_id in self.attribution.tie_broken:
            flags.append("workflow_tie_broken")
        return out, flags

    @staticmethod
    def _gone_before_request(obs, best, requested_at) -> bool:
        if best.state != "ABSENT" or requested_at is None:
            return False
        present = [o.observed_at for o in obs if o.state != "ABSENT"]
        last_present = max(present) if present else None
        if last_present is not None and last_present >= requested_at:
            return False
        return any(o.explicit and o.state == "ABSENT" and o.observed_at < requested_at
                   and (last_present is None or o.observed_at > last_present) for o in obs)

    def _content_names_someone_else(self, resource_id, identity, audit_at) -> str | None:
        mine = {(t.token_type, t.token_norm) for t in identity.tokens}
        units = [u for u in self.corpus.by_resource.get(resource_id, []) if u.kind == "state" and visible(u, audit_at)]
        toks = {(t.token_type, t.token_norm) for u in units for t in u.tokens}
        foreign = {t for t in toks if t[0] in ("email", "phone")} - mine
        if foreign and not (toks & mine):
            return sorted(foreign)[0][1]
        return None

    def _drop_earlier_request_evidence(self, case_id, user_id, requested_at, assessments, flags):
        """Evidence captured inside an earlier request window of the same person belongs to that earlier request
        (public sample case_07: Priya's object_19, seen only on 13 Feb during her earlier request case_61, is not
        part of her September request). Evidence before any request, between requests, or after this request
        still counts. Applies to accounts too (sample case_17: account_6523 proven gone on 03-10, inside Léonie's
        earlier request case_46). Workflow-only items have no evidence and are untouched."""
        earlier = [(c, q, a) for c, q, a in self.windows_by_user.get(user_id, [])
                   if c != case_id and requested_at and q < requested_at]
        if not earlier:
            return assessments
        kept = []
        for a in assessments:
            t = self.ev_times.get(a.evidence_id) if a.evidence_id else None
            if t is not None and requested_at and t < requested_at:
                owner = next((c for c, q, au in earlier if q <= t <= au), None)
                if owner:
                    flags.append(f"belongs_to_earlier_request:{a.resource_id}:{owner}:{a.evidence_id}")
                    continue
            kept.append(a)
        return kept

    def run_case(self, req: dict) -> CaseResult:
        cid = req["case_id"]
        audit_at = parse_ts(req["audit_at"])
        is_deletion, why = self.classify(req["request_text"])
        if cid in self.class_override:
            is_deletion, why = self.class_override[cid], f"investigator_override:{why}"
        if not is_deletion:
            return CaseResult(cid, "NOT_APPLICABLE", [], flags=[f"classifier:{why}"])
        class_flags = [f"classifier:{why}"] if ("DISAGREE" in why or "injection=True" in why) else []
        identity = self.store.resolve_request(req["email"], parse_ts(req["requested_at"]))
        if identity is None:
            return CaseResult(cid, "INCOMPLETE", [], flags=["identity_unresolved"])
        assessments, flags = self.assess(cid, identity, audit_at, parse_ts(req["requested_at"]))
        status, steps = build_steps(assessments)
        if not steps:   # nothing found at all: suspicious for a deletion request, send to review
            flags.append("no_resources_found")
        # Expectation check (user's Step C): every public answer has an account step and nearly all a retained
        # audit record. A missing one is an expectation, not a fact: it is flagged and routed to the investigator,
        # never filled in.
        systems = {a.system_id for a in assessments}
        if "account_service" not in systems:
            flags.append("expected_account_missing")
        if "security_service" not in systems:
            flags.append("expected_retained_missing")
        res = CaseResult(cid, status, steps, assessments, class_flags + flags)
        res.errors = validate_row(status, res.steps_json(), audit_at, self.ev_times)
        return res
