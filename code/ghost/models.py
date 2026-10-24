"""Core data structures shared by every stage."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

# Normalized observation states.
PRESENT, ABSENT = "PRESENT", "ABSENT"
IDENTIFIABLE, ANONYMIZED, REDACTED = "IDENTIFIABLE", "ANONYMIZED", "REDACTED"
ACTIVE, DISABLED, BLOCKED = "ACTIVE", "DISABLED", "BLOCKED"

# Unit kinds (what a unit can prove).
STATE, CLAIM, FLOW = "state", "claim", "flow"

#state: evidence + "check" activity rows like CHECK_DATA_FLOW
#claim: activity row like DELETE_RECORD
#flow: Activity rows like SYNC_RECORD, INDEX_RECORD, CREATE_EXPORT, RESTORE_BACKUP, REFRESH_CACHE

@dataclass
class Token:
    token_type: str      # email | phone | email_hash | user_id | name
    token_norm: str
    field_name: str


@dataclass
class Unit:
    """One observation of one resource, from one evidence item."""
    unit_id: str
    evidence_id: str          # file_id or activity_id: what a step cites
    cite_time: datetime       # manifest captured_at (file) or event_time (activity): citation gate
    observed_at: datetime     # when the observed state held (orders the timeline)
    system_id: str
    resource_id: str
    category: str | None
    state: str | None
    kind: str = STATE
    copy: str = "primary"     # replica / table label, for drift rules
    tokens: list[Token] = field(default_factory=list)
    fields: dict = field(default_factory=dict)


@dataclass
class Scope:
    """A full snapshot of one system at one time: a resource missing from it is absent."""
    evidence_id: str
    cite_time: datetime
    observed_at: datetime
    system_id: str
    copy: str
    resource_ids: frozenset


@dataclass
class IdentityToken:
    user_id: str
    token_type: str
    token_norm: str
    valid_from: datetime | None
    valid_to: datetime | None   # None = still current


@dataclass
class Identity:
    user_id: str
    tokens: list[IdentityToken]

    def norms(self) -> set[tuple[str, str]]:
        return {(t.token_type, t.token_norm) for t in self.tokens}


@dataclass
class Assessment:
    """Required vs observed treatment of one resource at audit_at."""
    system_id: str
    resource_id: str
    category: str
    current_state: str
    target: str                # DELETE | REDACT | ANONYMIZE | RETAIN | DISABLE | BLOCK
    evidence_id: str
    compliant: bool
    flags: list[str] = field(default_factory=list)


@dataclass
class Step:
    step_no: int
    phase: str
    system_id: str
    resource_id: str
    operation: str
    state: str
    evidence_id: str

    def to_dict(self) -> dict:
        return {
            "step_no": self.step_no, "phase": self.phase, "system_id": self.system_id,
            "resource_id": self.resource_id, "operation": self.operation,
            "state": self.state, "evidence_id": self.evidence_id,
        }
