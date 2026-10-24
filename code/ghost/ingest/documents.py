"""PDF documents: text extraction with pypdf (all four PDFs have a text layer, so no vision call is needed)."""
from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path

from pypdf import PdfReader

from ..models import PRESENT, Unit
from .common import RESOURCE_RE, UnitFactory


def pdf_text(path: Path) -> str:
    return "\n".join((p.extract_text() or "") for p in PdfReader(str(path)).pages)


def parse_pdf(path: Path, evidence_id: str, cite: datetime, f: UnitFactory) -> tuple[list[Unit], list]:
    """One PRESENT unit per resource id named in the document, carrying the document's identifiers.

    Milestone 1 treatment: a business document that names a resource shows the resource exists at capture time.
    """
    text = pdf_text(path)
    units = []
    for rid in sorted(set(RESOURCE_RE.findall(text))):
        rec = {"document_text": text[:4000], "details": text}
        units.append(f.make(evidence_id=evidence_id, cite_time=cite, observed_at=cite, system_id=None,
                            resource_id=rid, rec=rec, state=PRESENT,
                            collection="attachments" if "attachment" in path.name else "document"))
    return units, []
