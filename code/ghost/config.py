"""Paths, resolved relative to the repository root so the code runs from any directory."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATASET = ROOT / "dataset"
EVIDENCE = DATASET / "evidence"
BUILD = ROOT / "build"
OUTPUT_CSV = ROOT / "output.csv"
