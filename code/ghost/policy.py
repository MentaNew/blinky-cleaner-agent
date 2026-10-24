"""deletion_rules.csv applied to one resource: category -> required treatment -> compliant or not."""
from __future__ import annotations

import csv

from .config import DATASET
from .models import ABSENT, ANONYMIZED, BLOCKED, DISABLED, PRESENT, REDACTED

ACTION_TARGET = {"DELETE": "DELETE", "REDACT": "REDACT", "ANONYMIZE": "ANONYMIZE", "RETAIN": "RETAIN"}

# Categories that are processes rather than stored records.
PROCESS_TARGET = {"DATA_FLOW": "DISABLE"}


def load_rules() -> dict[str, dict]:
    with (DATASET / "deletion_rules.csv").open(newline="") as fh:
        return {r["data_category"]: r for r in csv.DictReader(fh)}


RULES = load_rules()


def target_for(category: str) -> str | None:
    if category in PROCESS_TARGET:
        return PROCESS_TARGET[category]
    if category == "BACKUP_ARCHIVE":      # retain the archive, but restore access must be blocked
        return "BLOCK"
    rule = RULES.get(category)
    return ACTION_TARGET.get(rule["required_action"]) if rule else None


def compliant(target: str, state: str) -> bool:
    if target == "DELETE":
        return state == ABSENT
    if target == "REDACT":
        return state in {REDACTED, ABSENT}
    if target == "ANONYMIZE":
        return state in {ANONYMIZED, ABSENT}
    if target == "RETAIN":
        return state == PRESENT
    if target == "DISABLE":
        return state in {DISABLED, ABSENT}
    if target == "BLOCK":
        return state in {BLOCKED, ABSENT}
    return False
