"""Build code.zip for submission.

Contents: README.md (from code/README.md), requirements.txt, code/ (no caches), evaluation/ (reports).
Never included: dataset/, docs/ (private notes), experiments/ (raw LLM logs), build/ (cache, index, logs),
.env and other secrets, virtual environments, output.csv (submitted separately), nested archives.

Usage: .venv/bin/python code/package.py
"""
from __future__ import annotations

import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "code.zip"
SKIP_PARTS = {"__pycache__", ".pytest_cache", ".venv", "venv", "env", "build", "dataset", "docs", "experiments"}
SKIP_SUFFIX = {".pyc", ".zip", ".sqlite"}


def wanted(path: Path) -> bool:
    rel = path.relative_to(ROOT)
    if any(part in SKIP_PARTS for part in rel.parts) or path.suffix in SKIP_SUFFIX:
        return False
    return not path.name.startswith(".env") and path.name != ".DS_Store"


def main() -> int:
    required = [ROOT / "evaluation" / "evaluation_report.md", ROOT / "evaluation" / "usage_report.md",
                ROOT / "code" / "README.md", ROOT / "requirements.txt", ROOT / "code" / "main.py"]
    missing = [str(p.relative_to(ROOT)) for p in required if not p.exists()]
    if missing:
        raise SystemExit(f"missing required files: {missing}")
    files = [ROOT / "requirements.txt"]
    files += sorted(p for p in (ROOT / "code").rglob("*") if p.is_file() and wanted(p) and p.name != "README.md")
    files += sorted(p for p in (ROOT / "evaluation").rglob("*") if p.is_file() and wanted(p))
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(ROOT / "code" / "README.md", "README.md")
        for p in files:
            zf.write(p, str(p.relative_to(ROOT)))
    with zipfile.ZipFile(OUT) as zf:
        names = zf.namelist()
    bad = [n for n in names if any(x in n for x in (".env", "dataset/", "docs/", "experiments/", "build/", "__pycache__"))]
    if bad:
        OUT.unlink()
        raise SystemExit(f"refusing to package forbidden paths: {bad}")
    print(f"wrote {OUT} ({OUT.stat().st_size:,} bytes, {len(names)} files)")
    for n in names:
        print("  ", n)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
