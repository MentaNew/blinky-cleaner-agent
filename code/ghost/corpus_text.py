"""One searchable text corpus for the investigator: every raw text evidence file, the PDF text, the screenshot
transcriptions (vision output) and every system_activity row. Each entry keeps its citable id and capture time,
so time rules can be checked on whatever the agent finds.
"""
from __future__ import annotations

import csv
import re
from dataclasses import dataclass
from datetime import datetime

from .config import DATASET
from .ingest.documents import pdf_text
from .normalize import parse_ts

TEXT_SUFFIXES = {".json", ".log", ".txt", ".sql"}


@dataclass
class Doc:
    evidence_id: str
    cite_time: datetime
    source: str          # "file", "pdf_text", "vision_transcription", "activity"
    text: str


def build_text_corpus(corpus) -> dict[str, Doc]:
    docs: dict[str, Doc] = {}
    for fid, row in sorted(corpus.manifest.items()):
        path = DATASET / row["file_path"]
        cite = parse_ts(row["captured_at"])
        if path.suffix.lower() in TEXT_SUFFIXES:
            docs[fid] = Doc(fid, cite, "file", path.read_text())
        elif path.suffix.lower() == ".pdf":
            docs[fid] = Doc(fid, cite, "pdf_text", pdf_text(path))
        elif fid in getattr(corpus, "vision_text", {}):
            docs[fid] = Doc(fid, cite, "vision_transcription", corpus.vision_text[fid])
    with (DATASET / "system_activity.csv").open(newline="") as fh:
        for r in csv.DictReader(fh):
            line = ",".join(r[k] for k in ("activity_id", "event_time", "event_type", "source_system",
                                           "target_system", "resource_id", "reported_result", "details"))
            docs[r["activity_id"]] = Doc(r["activity_id"], parse_ts(r["event_time"]), "activity", line)
    return docs


def _token_re(token: str) -> re.Pattern:
    # Whole-token match: the token must not be glued to other id characters (so audit_record_170 does not match
    # audit_record_1707, and an email does not match a longer email).
    return re.compile(r"(?<![\w.@+-])" + re.escape(token) + r"(?![\w@+-]|\.\w)", re.IGNORECASE)


def grep(docs: dict[str, Doc], token: str, limit: int = 25) -> list[dict]:
    token = str(token).strip()
    if len(token) < 4:
        return []
    pat = _token_re(token)
    hits = []
    for d in docs.values():
        if not pat.search(d.text):
            continue
        for line in d.text.splitlines():
            if pat.search(line):
                hits.append({"evidence_id": d.evidence_id, "captured_at": d.cite_time.isoformat(),
                             "source": d.source, "line": line.strip()[:300]})
                if len(hits) >= limit:
                    return hits
    return hits


def normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()
