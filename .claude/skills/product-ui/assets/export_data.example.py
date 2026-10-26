"""Export pattern: turn a project's real outputs into data.js for the product UI.

Copy, rename and fill the three TODOs. No model calls, no invented values: every field comes from a file the
project already produces. Run from the repository root:  python ui/export_data.py
"""
from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "ui" / "data.js"


def load_rows(path: Path) -> list[dict]:
    """TODO 1: read the project's main result file (one row per queue item)."""
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def to_row(src: dict) -> dict:
    """TODO 2: map one source row to the UI shape (see data.example.js). Facts only."""
    return {
        "id": src["id"],
        "who": src.get("email", ""),
        "received_at": src["received_at"],
        "ref_at": src["checked_at"],          # the time the result is valid for (due dates are measured here)
        "claim": src.get("reported_status", ""),
        "status": src["status"],
        "text": src.get("input_text", ""),
        "children": json.loads(src.get("children_json") or "[]"),
        "steps": json.loads(src.get("steps_json") or "[]"),
        "notes": [],
    }


def main() -> int:
    # TODO 3: one entry per dataset or environment the user should switch between
    workspaces = {"main": {"label": "Main", "rows": [to_row(r) for r in load_rows(ROOT / "output.csv")]}}
    evidence: dict = {}                       # id -> {kind, t, path (relative to the UI folder), text}
    data = {"generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "workspaces": workspaces, "evidence": evidence}
    OUT.write_text("window.APPDATA = " + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n")
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
