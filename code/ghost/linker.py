"""Connect a resolved identity to resources through evidence available at audit_at.

identity tokens -> units carrying them (attributed to whoever held the token at the unit's time)
                -> their resource_ids -> one hop over resource references (join keys).
No further expansion: resource -> other identifiers -> more resources would pull in other people's data.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime

from .identity import IdentityStore
from .index import Corpus
from .models import Identity, Unit

LINK_TYPES = {"email", "phone", "email_hash", "user_id"}


@dataclass
class LinkResult:
    resources: dict = field(default_factory=dict)        # resource_id -> list of linking unit ids
    conflicts: dict = field(default_factory=lambda: defaultdict(set))   # resource_id -> other user_ids


def visible(u: Unit, audit_at: datetime) -> bool:
    return u.cite_time <= audit_at and u.observed_at <= audit_at


def link(identity: Identity, corpus: Corpus, store: IdentityStore, audit_at: datetime) -> LinkResult:
    res = LinkResult()
    direct: dict[str, list[str]] = defaultdict(list)
    for tk in identity.tokens:
        if tk.token_type not in LINK_TYPES:
            continue
        for u in corpus.by_token.get((tk.token_type, tk.token_norm), []):
            if not visible(u, audit_at):
                continue
            if store.owner_at(tk.token_type, tk.token_norm, u.observed_at) != identity.user_id:
                continue
            direct[u.resource_id].append(u.unit_id)

    # Conflicts: a linked resource whose units also carry another person's identifier.
    for rid in direct:
        for u in corpus.by_resource.get(rid, []):
            if not visible(u, audit_at):
                continue
            for t in u.tokens:
                if t.token_type in LINK_TYPES:
                    owner = store.owner_at(t.token_type, t.token_norm, u.observed_at)
                    if owner and owner != identity.user_id:
                        res.conflicts[rid].add(owner)

    linked = dict(direct)
    # One hop over join keys, both directions.
    for rid in list(direct):
        for u in corpus.by_resource.get(rid, []):
            if not visible(u, audit_at):
                continue
            for t in u.tokens:
                if t.token_type == "resource" and t.token_norm not in linked:
                    linked.setdefault(t.token_norm, []).append(u.unit_id)
        for u in corpus.by_token.get(("resource", rid), []):
            if visible(u, audit_at) and u.resource_id not in linked:
                linked.setdefault(u.resource_id, []).append(u.unit_id)
    res.resources = linked
    return res
