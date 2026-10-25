"""Offline stage: parse every evidence file once and build the token / resource index.

The index lives in memory for the pipeline and is also written to build/index.sqlite so the investigator
(and a human) can query it read-only.
"""
from __future__ import annotations

import csv
import json
import re
import sqlite3
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

from .config import BUILD, DATASET
from .ingest.activity import parse_activity
from .ingest.common import UnitFactory
from .ingest.documents import parse_pdf
from .ingest.logs import parse_log
from .ingest.records import parse_handover, parse_json
from .ingest.sql_dumps import parse_sql
from .models import Scope, Unit
from .normalize import parse_ts


@dataclass
class Corpus:
    units: list[Unit] = field(default_factory=list)
    scopes: list[Scope] = field(default_factory=list)
    manifest: dict = field(default_factory=dict)          # file_id -> row
    skipped: list[str] = field(default_factory=list)      # files with no parser yet (e.g. images before vision)
    by_resource: dict = field(default_factory=lambda: defaultdict(list))
    by_token: dict = field(default_factory=lambda: defaultdict(list))
    file_counts: dict = field(default_factory=dict)
    vision_report: dict = field(default_factory=dict)
    vision_unmatched: list = field(default_factory=list)   # (file_id, cite, record) with a business id
    vision_text: dict = field(default_factory=dict)        # file_id -> raw transcription (searchable corpus)

    def finalize(self):
        for u in self.units:
            self.by_resource[u.resource_id].append(u)
            for t in u.tokens:
                self.by_token[(t.token_type, t.token_norm)].append(u)

    def evidence_ids(self) -> set[str]:
        return set(self.manifest)


def parse_file(path: Path, file_id: str, cite, f: UnitFactory):
    suffix = path.suffix.lower()
    if suffix == ".json":
        return parse_json(path, file_id, cite, f)
    if suffix == ".sql":
        return parse_sql(path, file_id, cite, f)
    if suffix == ".log":
        return parse_log(path, file_id, cite, f)
    if suffix == ".txt":
        return parse_handover(path, file_id, cite, f)
    if suffix == ".pdf":
        return parse_pdf(path, file_id, cite, f)
    return None


def build_corpus(extra_units: list[Unit] | None = None, client=None, model: str | None = None) -> Corpus:
    corpus = Corpus()
    f = UnitFactory()
    with (DATASET / "evidence_files.csv").open(newline="") as fh:
        for row in csv.DictReader(fh):
            corpus.manifest[row["file_id"]] = row
    for file_id, row in sorted(corpus.manifest.items()):
        path = DATASET / row["file_path"]
        cite = parse_ts(row["captured_at"])
        res = parse_file(path, file_id, cite, f)
        if res is None:
            corpus.skipped.append(file_id)
            continue
        units, scopes = res
        corpus.units.extend(units)
        corpus.scopes.extend(scopes)
        corpus.file_counts[file_id] = len(units)
    if client is not None:      # screenshots: vision extraction (cached; calls only if the client allows them)
        from .llm.vision import extract_images
        vis_units, report = extract_images(corpus.manifest, DATASET, client, model, f, corpus.vision_unmatched,
                                           corpus.vision_text)
        corpus.units.extend(vis_units)
        corpus.vision_report = report
        for fid, msg in report.items():
            if not msg.startswith("skipped"):
                corpus.skipped.remove(fid)
                corpus.file_counts[fid] = sum(1 for u in vis_units if u.evidence_id == fid)
    activity_units = parse_activity(DATASET / "system_activity.csv", f)
    corpus.units.extend(activity_units)
    corpus.units.extend(resolve_aliases(corpus, activity_units, f))
    if extra_units:
        corpus.units.extend(extra_units)
    corpus.finalize()
    return corpus


def write_sqlite(corpus: Corpus, path: Path | None = None) -> Path:
    path = path or BUILD / "index.sqlite"
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.unlink()
    con = sqlite3.connect(path)
    con.executescript("""
        CREATE TABLE units(unit_id TEXT PRIMARY KEY, evidence_id TEXT, cite_time TEXT, observed_at TEXT,
                           system_id TEXT, resource_id TEXT, category TEXT, state TEXT, kind TEXT, copy TEXT,
                           fields TEXT);
        CREATE TABLE tokens(token_norm TEXT, token_type TEXT, field_name TEXT, unit_id TEXT);
        CREATE TABLE scopes(evidence_id TEXT, observed_at TEXT, system_id TEXT, copy TEXT, resource_ids TEXT);
        CREATE INDEX idx_token ON tokens(token_norm);
        CREATE INDEX idx_res ON units(resource_id);
    """)
    con.executemany("INSERT INTO units VALUES (?,?,?,?,?,?,?,?,?,?,?)", [
        (u.unit_id, u.evidence_id, u.cite_time.isoformat(), u.observed_at.isoformat(), u.system_id,
         u.resource_id, u.category, u.state, u.kind, u.copy, json.dumps(u.fields, default=str))
        for u in corpus.units])
    con.executemany("INSERT INTO tokens VALUES (?,?,?,?)", [
        (t.token_norm, t.token_type, t.field_name, u.unit_id) for u in corpus.units for t in u.tokens])
    con.executemany("INSERT INTO scopes VALUES (?,?,?,?,?)", [
        (s.evidence_id, s.observed_at.isoformat(), s.system_id, s.copy, json.dumps(sorted(s.resource_ids)))
        for s in corpus.scopes])
    con.commit()
    con.close()
    return path


# "Data catalog linked X (alias) to ..." and "Attachment catalog confirmed X (alias) belongs only to ..."
ALIAS_RE = re.compile(r"(?:linked|confirmed) (\S+) \(([^)]+)\)")


def resolve_aliases(corpus: Corpus, activity_units: list[Unit], f: UnitFactory) -> list[Unit]:
    """Catalog rows ("Data catalog linked export_1842 (NST-2026-0718-1842) to ...") give business-id aliases.
    A PDF or screenshot that shows only the alias becomes an observation of the resource. The alias row itself must
    be visible at the case's audit_at for the resource to link (the linker checks that)."""
    from .ingest.documents import pdf_text
    from .ingest.common import RESOURCE_RE
    from .ingest.interpret import RESULT_STATE
    from .normalize import USER_ID_RE
    aliases = {}
    tombstone_subject = {}   # user_id -> tombstone resource (catalog alias of a tombstone is the person id)
    for u in activity_units:
        if u.fields.get("event_type") != "LINK_RESOURCE_IDENTITY":
            continue
        m = ALIAS_RE.search(u.fields.get("details", ""))
        if m and m.group(1) == u.resource_id and m.group(2) != u.resource_id:
            alias = m.group(2).strip().lower()
            if USER_ID_RE.match(alias) and u.resource_id.startswith("tombstone_"):
                tombstone_subject[alias] = u.resource_id
                continue
            # Otherwise a person id (user_17) or another resource id is not a business alias of this resource.
            if USER_ID_RE.match(alias) or RESOURCE_RE.fullmatch(alias):
                continue
            aliases[alias] = u.resource_id
    out = _tombstone_screens(corpus, tombstone_subject, f)
    if not aliases:
        return out
    for file_id, row in sorted(corpus.manifest.items()):
        path = DATASET / row["file_path"]
        if path.suffix.lower() != ".pdf":
            continue
        text = pdf_text(path).lower()
        for alias, rid in sorted(aliases.items()):
            if re.search(r"(?<![\w-])" + re.escape(alias) + r"(?![\w-])", text):
                cite = parse_ts(row["captured_at"])
                out.append(f.make(evidence_id=file_id, cite_time=cite, observed_at=cite, system_id=None,
                                  resource_id=rid, rec={"alias": alias, "source": "document_alias"}, state="PRESENT"))
    for file_id, cite, r in corpus.vision_unmatched:
        key = str(r.get("resource_id") or "").strip().lower()
        rid = aliases.get(key)
        if rid:
            st = RESULT_STATE.get(str(r.get("status") or "").upper())
            out.append(f.make(evidence_id=file_id, cite_time=cite, observed_at=cite, system_id=None, resource_id=rid,
                              rec={"alias": key, "source": "vision_alias"}, state=st,
                              kind="state" if st else "link"))
    return out


def _tombstone_screens(corpus: Corpus, tombstone_subject: dict, f: UnitFactory) -> list[Unit]:
    """Tombstone rule (agreed for case_46): a tombstone's catalog alias is the person id it keeps (e.g. tombstone_17
    -> user_17). A screenshot on which EVERY record carries that same user_id is a view of the retained reference,
    so it observes the tombstone: REDACTED when no record shows a name, email, phone or hash, IDENTIFIABLE otherwise.
    Only screenshot records without an internal id are used (they are what such a registry page shows)."""
    by_file: dict = {}
    for file_id, cite, r in corpus.vision_unmatched:
        by_file.setdefault((file_id, cite), []).append(r)
    out = []
    for (file_id, cite), recs in sorted(by_file.items()):
        users = {str(r.get("user_id") or "").strip().lower() for r in recs}
        if len(users) != 1:
            continue
        uid = next(iter(users))
        rid = tombstone_subject.get(uid)
        if not rid:
            continue
        exposed = any(r.get(k) for r in recs for k in ("email", "phone", "name", "email_hash"))
        out.append(f.make(evidence_id=file_id, cite_time=cite, observed_at=cite, system_id=None, resource_id=rid,
                          rec={"user_id": uid, "source": "vision_tombstone_view", "records_seen": len(recs)},
                          category="ACCOUNT_TOMBSTONE", state="IDENTIFIABLE" if exposed else "REDACTED"))
    return out
