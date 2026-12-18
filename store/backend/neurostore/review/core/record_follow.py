"""How the extraction record's Analysis and CoordinateSet entities follow a coordinate op, and
how a restore puts them back.

A coordinate set's local_id is the parse key of its points, and it lists the analyses they
belong to (`CoordinateSet.analyses`), so an op that changes a key re-keys its set."""

import copy

from neurostore.review.core import entities, references
from neurostore.review.core.defs import extraction_defs
from neurostore.review.core.lists import indexed, splice
from neurostore.review.errors import ReviewError
from neurostore.study_schema_tools import minimal

#: The record lists a coordinate op changes, each with the entities it holds.
LISTS = ("analyses", "coordinate_sets")


def follow(record, replacements, mint, new_stable_id):
    """Make the record's analyses and coordinate sets follow a coordinate op's
    ``replacements``.

    Each replacement is ``(old keys, new analyses)``, the target's key first. With no old key
    the op added an analysis, which gets a coordinate set and, when it is a result, an
    Analysis entity the set lists. Otherwise the target's set takes the first new analysis's
    key, copies of it (and of the analyses it lists) take the others, and the sets of the
    other old keys are deleted along with the analyses only they list; with no new analyses
    the entities are kept. ``mint(*parts)`` gives a local_id and ``new_stable_id()`` a new
    entity's stable_id. Returns the links a split leaves on its first part's analyses, but for
    its set's, and the references a merge leaves dangling.
    """
    reports = {}
    for old, new in replacements:
        if not old:
            _add(record, new[0], mint, new_stable_id)
        elif new:
            reports.update(_replace(record, old, new, mint, new_stable_id))
    return reports


def restore(record, payload):
    """Undo a coordinate op's record change: ``payload`` holds the entities it removed and
    inserted, each {list, index, entity}."""
    for name in LISTS:
        removed = [e for e in payload["remove"] if e["list"] == name]
        inserted = [e for e in payload["insert"] if e["list"] == name]
        if not removed and not inserted:
            continue
        remaining = splice(record.get(name) or [], removed, [], "entity", _local_id)
        taken = entities.index({**record, name: remaining})
        for entry in inserted:
            if entry["entity"]["local_id"] in taken:
                raise ReviewError(f"local_id {entry['entity']['local_id']!r} already exists")
        record[name] = splice(remaining, [], inserted, "entity", _local_id)


def entries(items, others):
    """Each entity of ``items``, ``{list name: entities}``, that ``others`` lacks, as {list,
    index, entity}."""
    return [
        {"list": name, **entry}
        for name in LISTS
        for entry in indexed(items[name], others[name], "entity")
    ]


def marks(before, after):
    """The (state key, provenance state) pairs of the entities that changed from ``before`` to
    ``after``, each ``{list name: entities}``: one added or removed, or a set re-keyed (the one
    stable_id under another local_id), whose analyses slot is the link that changed."""
    found = []
    for name in LISTS:
        old = {item["local_id"]: item for item in before[name]}
        new = {item["local_id"]: item for item in after[name]}
        rekeyed = _rekeyed(before[name], after[name])
        for local_id, item in new.items():
            was = old.get(rekeyed.get(local_id, local_id))
            if was is None:
                found.append((f"entity:{local_id}", "added"))
            elif item != was:
                found.append((f"slot:{local_id}:analyses", "edited"))
        kept = new.keys() | set(rekeyed.values())
        found.extend(
            (f"entity:{local_id}", "removed") for local_id in old if local_id not in kept
        )
    return found


def _rekeyed(before, after):
    """``{local_id: its local_id before}`` of each entity of ``after`` whose stable_id an entity
    of ``before`` carries under another local_id."""
    was = {item["stable_id"]: item["local_id"] for item in before if item.get("stable_id")}
    return {
        item["local_id"]: was[item.get("stable_id")]
        for item in after
        if was.get(item.get("stable_id"), item["local_id"]) != item["local_id"]
    }


def _add(record, analysis, mint, new_stable_id):
    """Gives an added analysis a coordinate set, which lists a new Analysis entity when it is a
    result."""
    listed = []
    if analysis["role"] == "result":
        item = {**_new_analysis(analysis, mint()), "stable_id": new_stable_id()}
        record.setdefault("analyses", []).append(item)
        listed = [item["local_id"]]
    item = {**_new_set(analysis, listed), "stable_id": new_stable_id()}
    record.setdefault("coordinate_sets", []).append(item)


def _replace(record, old, new, mint, new_stable_id):
    sets = record.get("coordinate_sets") or []
    items = record.get("analyses") or []
    target = next((s for s in sets if s["local_id"] == old[0]), None)
    pointing = _listed(items, [target] if target is not None else [])
    report = {}
    if len(new) > 1:
        ids = {item["local_id"] for item in pointing}
        report["links"] = [
            ref for ref in references.references_in(entities.index(record))
            if ref["target_entity"] in ids and ref["entity"] != old[0]
        ]
    if target is not None:
        _rekey(sets, items, target, pointing, new, mint, new_stable_id)
    if len(old) > 1:
        merged = [s for s in sets if s["local_id"] in old[1:]]
        kept = {i for s in sets if s not in merged for i in s.get("analyses") or []}
        doomed = {item["local_id"] for item in _listed(items, merged)} - kept
        record["coordinate_sets"] = [s for s in sets if s not in merged]
        record["analyses"] = [item for item in items if item["local_id"] not in doomed]
        report["references"] = [
            ref for ref in references.references_in(entities.index(record))
            if ref["target_entity"] in doomed
        ]
    return report


def _rekey(sets, items, target, pointing, new, mint, new_stable_id):
    """``target`` takes the first new key; each other new key gets a copy of it listing copies
    of the analyses ``pointing``, each copy placed after its original."""
    followers = [
        {**copy.deepcopy(target), "local_id": part["key"], "stable_id": new_stable_id(),
         "analyses": []}
        for part in new[1:]
    ]
    for item in pointing:
        copies = []
        for n, follower in enumerate(followers, 2):
            copied = copy.deepcopy(item)
            copied["local_id"] = mint(item["local_id"], n)
            copied["stable_id"] = new_stable_id()
            follower["analyses"].append(copied["local_id"])
            copies.append(copied)
        position = items.index(item) + 1
        items[position:position] = copies
    target["local_id"] = new[0]["key"]
    position = sets.index(target) + 1
    sets[position:position] = followers


def _listed(items, sets):
    """The Analysis items among ``items`` that one of ``sets`` lists."""
    ids = {i for s in sets for i in s.get("analyses") or []}
    return [item for item in items if item["local_id"] in ids]


def _new_analysis(analysis, local_id):
    """A new Analysis entity for an added result analysis: its name, every other required
    slot not reported."""
    defs = extraction_defs()
    item = minimal(defs, defs["Analysis"])
    item.update(local_id=local_id, name=_extracted(analysis["name"]))
    return item


def _new_set(analysis, listed):
    """A new CoordinateSet entity for an added analysis: its key and role, listing ``listed``."""
    defs = extraction_defs()
    item = minimal(defs, defs["CoordinateSet"])
    item.update(local_id=analysis["key"], role=_extracted(analysis["role"]), analyses=listed)
    return item


def _extracted(value):
    return {"extraction_status": "extracted", "value": value, "evidence": {"status": "not_found"}}


def _local_id(item):
    return item["local_id"]
