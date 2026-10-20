"""Build packages/reader/fixtures/records.json from canary exports.

Stories group curated canary events; everything else (claims, assertions, sources, documents, entities,
roles, links) follows from those events. Entities are enriched from Wikidata: image, flag or logo,
coordinates and description.

usage: python3 -I build_fixtures.py <raw_dir> <out.json>
"""

import json
import sys
import time
import urllib.parse
import urllib.request

TOPICS = [
    {"id": "tp_saudi_houthi", "name": "Saudi–Houthi war"},
    {"id": "tp_russia_ukraine", "name": "Russia–Ukraine war"},
    {"id": "tp_us_russia", "name": "US–Russia relations"},
    {"id": "tp_israel_politics", "name": "Israeli politics"},
    {"id": "tp_france_unrest", "name": "Cost-of-living unrest in France"},
    {"id": "tp_canada_unity", "name": "Canadian unity"},
    {"id": "tp_holy_see", "name": "The Holy See"},
    {"id": "tp_canada_defence", "name": "Canadian Armed Forces"},
]

# Story id -> (topics, event id prefixes). Prefixes are unique within the exports.
STORIES = {
    "st_egypt_saudi": (
        ["tp_saudi_houthi"],
        "ev_6c3cbc0b ev_12e7a148 ev_dabfeb55 ev_4ec00222 ev_64eb762a ev_7431533d ev_9da6343f ev_76a50956 ev_264f852f ev_289b2609 ev_7dc59bd3 ev_46cd92d2 ev_9a33b286 ev_ed6396f3",
    ),
    "st_houthi_strikes": (
        ["tp_saudi_houthi"],
        "ev_ccc645b3 ev_9e4eeb5a ev_b893b37d ev_4d515844 ev_c6faf08e ev_97466505 ev_899c5d4d ev_8f5481da ev_0e9f47d2 ev_5a0e1ae9 ev_8899379c ev_7461e403 ev_7a9c9d33 ev_b5e71e76 ev_8dcb0df7 ev_1b0b816d ev_83ad9390 ev_30f86a85 ev_fb9f32b8 ev_9f80905a ev_0102b51e",
    ),
    "st_energy_war": (
        ["tp_russia_ukraine"],
        "ev_cf67fcc0 ev_592bacac ev_b47c55d0 ev_532c8b60 ev_044021a3 ev_880cf1c8 ev_ba0fcd75 ev_85cfd5b5 ev_8fe28a25 ev_4074d1d6 ev_6dc2ad0e ev_1695e24e ev_21105d19 ev_97e3c40d ev_cd678581",
    ),
    "st_kyiv_washington": (
        ["tp_russia_ukraine", "tp_us_russia"],
        "ev_62ab79de ev_b9408f2e ev_da8d4536 ev_d1f156d2 ev_bc7d6390 ev_ad250498 ev_62114eb9",
    ),
    "st_sanctions_thaw": (
        ["tp_us_russia", "tp_russia_ukraine"],
        "ev_947f98b2 ev_7f94ed0c ev_d76fff52 ev_5256b261 ev_d7ec7bf4",
    ),
    "st_israel_election": (["tp_israel_politics"], "ev_7b28d8b3 ev_4794e1cc"),
    "st_france_protests": (
        ["tp_france_unrest"],
        "ev_2500d9c9 ev_0529b859 ev_3f26d492 ev_b95d09c9",
    ),
    "st_alberta_vote": (["tp_canada_unity"], "ev_b745d091"),
    "st_pope_health": (
        ["tp_holy_see"],
        "ev_543fcd4e ev_64e62d8e ev_a496fc19 ev_9239accc ev_6046c347 ev_438b8fdb",
    ),
    "st_wainwright_fire": (["tp_canada_defence"], "ev_5cb350e9"),
}

UA = "WorldLedger/0.1 (fixture builder; owner contact via worldledger.co.uk)"


def load(raw_dir: str) -> dict:
    merged: dict[str, dict] = {}
    for name in ("saudi", "ukraine", "sanctions", "light"):
        data = json.load(open(f"{raw_dir}/{name}.json"))
        for key, rows in data.items():
            bucket = merged.setdefault(key, {})
            for row in rows:
                # A role row's id is its entity's; the same entity holds roles in many events.
                ident = (
                    json.dumps(row, sort_keys=True)
                    if key == "roles"
                    else row.get("id") or json.dumps(row, sort_keys=True)
                )
                bucket[ident] = row
    return {key: list(rows.values()) for key, rows in merged.items()}


def wikidata(qids: list[str]) -> dict:
    found = {}
    for i in range(0, len(qids), 50):
        part = "|".join(qids[i : i + 50])
        url = "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(
            {
                "action": "wbgetentities",
                "ids": part,
                "props": "claims|descriptions|labels",
                "languages": "en",
                "format": "json",
            }
        )
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as res:
            found.update(json.load(res).get("entities", {}))
        time.sleep(0.5)
    return found


def first_value(entity: dict, prop: str):
    for statement in entity.get("claims", {}).get(prop, []):
        value = statement.get("mainsnak", {}).get("datavalue", {}).get("value")
        if value is not None:
            return value
    return None


def commons(file_name: str, width: int = 240) -> str:
    return (
        "https://commons.wikimedia.org/wiki/Special:FilePath/"
        + urllib.parse.quote(file_name.replace(" ", "_"))
        + f"?width={width}"
    )


def main() -> None:
    raw_dir, out_path = sys.argv[1:]
    data = load(raw_dir)
    events_by_prefix = {e["id"][:11]: e for e in data["events"]}
    story_of: dict[str, str] = {}
    stories = []
    for story_id, (topics, prefixes) in STORIES.items():
        stories.append({"id": story_id, "topicIds": topics})
        for prefix in prefixes.split():
            event = events_by_prefix[prefix]
            story_of[event["id"]] = story_id
    events = [
        {
            "id": e["id"],
            "storyId": story_of[e["id"]],
            "headline": e["title"],
            "summary": e["summary"],
            "type": e["type"],
            "family": e["family"],
            "place": e["place_name"],
            "country": e["country"],
            "timeStart": e["time_start"],
            "timePrecision": e["time_precision"],
            "impact": e["impact"],
            "scheduled": bool(e["scheduled"]),
            "background": bool(e["background"]),
            "createdAt": e["created_at"],
        }
        for e in data["events"]
        if e["id"] in story_of
    ]
    event_ids = {e["id"] for e in events}
    claims = [
        {
            "id": c["id"],
            "eventId": c["event_id"],
            "proposition": c["proposition"],
            "modality": c["modality"],
            "highImpact": c["high_impact"],
            "selfAttested": bool(c["self_attested"]),
            "central": bool(c["central"]),
            "quantity": json.loads(c["quantity"]) if c["quantity"] else None,
            "timeStart": c["time_start"],
            "timePrecision": c["time_precision"],
            "label": c["trust_label"],
            "createdAt": c["created_at"],
        }
        for c in data["claims"]
        if c["event_id"] in event_ids
    ]
    claim_ids = {c["id"] for c in claims}
    sources: dict[str, dict] = {}
    documents: dict[str, dict] = {}
    assertions = []
    for a in data["assertions"]:
        if a["claim_id"] not in claim_ids:
            continue
        source_id = "src_" + "".join(ch if ch.isalnum() else "_" for ch in a["source_name"].lower()).strip("_")
        sources[source_id] = {
            "id": source_id,
            "name": a["source_name"],
            "kind": a["source_kind"],
            "bloc": a["bloc"],
            "originGroup": a["origin_group"],
        }
        documents[a["document_id"]] = {
            "id": a["document_id"],
            "sourceId": source_id,
            "url": a["url"],
            "title": a["doc_title"],
            "publishedAt": a["published_at"],
        }
        assertions.append(
            {
                "id": a["id"],
                "claimId": a["claim_id"],
                "documentId": a["document_id"],
                "sourceId": source_id,
                "actorEntityId": a["actor_entity_id"],
                "actorLabel": a["actor_label"],
                "relayChain": json.loads(a["relay_chain"]) if a["relay_chain"] else [],
                "stance": a["stance"],
                "span": a["span"],
                "spanEnglish": a["span_english"],
            }
        )
    roles = [
        {"eventId": r["event_id"], "entityId": r["id"], "role": r["role"]}
        for r in data["roles"]
        if r["event_id"] in event_ids
    ]
    entity_rows = {r["id"]: r for r in data["roles"] if r["event_id"] in event_ids}
    qids = sorted({r["qid"] for r in entity_rows.values() if r["qid"]})
    wd = wikidata(qids)
    entities = []
    for r in entity_rows.values():
        item = wd.get(r["qid"] or "", {})
        image_file = first_value(item, "P18")
        flag_file = first_value(item, "P41")
        logo_file = first_value(item, "P154")
        coord = first_value(item, "P625")
        picture = flag_file if r["type"] == "state" and flag_file else (image_file or logo_file or flag_file)
        entities.append(
            {
                "id": r["id"],
                "name": r["name"],
                "type": r["type"],
                "qid": r["qid"],
                "description": r["description"],
                "wikidataDescription": item.get("descriptions", {}).get("en", {}).get("value"),
                "country": r["country"],
                "image": {"url": commons(picture), "file": picture} if picture else None,
                "coords": [coord["longitude"], coord["latitude"]] if isinstance(coord, dict) and "latitude" in coord else None,
            }
        )
    relations = [
        {
            "claimId": r["claim_id"],
            "otherClaimId": r["other_claim_id"],
            "kind": r["kind"],
        }
        for r in data["claimRelations"]
        if r["claim_id"] in claim_ids and r["other_claim_id"] in claim_ids
    ]
    links = [
        {
            "fromEventId": l["from_event_id"],
            "toEventId": l["to_event_id"],
            "type": l["type"],
            "rationale": l["rationale"],
        }
        for l in data["links"]
        if l["from_event_id"] in event_ids and l["to_event_id"] in event_ids
    ]
    updates = [
        {
            "id": u["id"],
            "eventId": u["event_id"],
            "kind": u["kind"],
            "headline": u["headline"],
            "claimIds": json.loads(u["claim_ids"]) if u["claim_ids"] else [],
            "at": u["created_at"],
        }
        for u in data["updates"]
        if u["event_id"] in event_ids and u["material"]
    ]
    out = {
        "capturedAt": int(time.time() * 1000),
        "topics": TOPICS,
        "stories": stories,
        "events": sorted(events, key=lambda e: e["timeStart"]),
        "claims": claims,
        "assertions": assertions,
        "claimRelations": relations,
        "sources": sorted(sources.values(), key=lambda s: s["name"]),
        "documents": list(documents.values()),
        "entities": sorted(entities, key=lambda e: e["name"]),
        "roles": roles,
        "eventLinks": links,
        "updates": sorted(updates, key=lambda u: u["at"]),
    }
    json.dump(out, open(out_path, "w"), ensure_ascii=False, separators=(",", ":"))
    print(
        {k: len(v) for k, v in out.items() if isinstance(v, list)},
        "entities with image",
        sum(1 for e in entities if e["image"]),
        "with coords",
        sum(1 for e in entities if e["coords"]),
    )


main()
