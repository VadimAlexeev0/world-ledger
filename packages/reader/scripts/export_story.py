"""Export canary events matching title patterns, with claims, assertions, entities, links and updates, as JSON.

usage: python3 -I export_story.py <out.json> <since_days> <pattern> [<pattern> ...]
Patterns are SQL LIKE fragments matched against event titles. LEDGER_DB names another stage's D1.
"""

import json
import os
import subprocess
import sys

DB = os.environ.get("LEDGER_DB", "world-ledger-database-canary-xqcs2dkxbhkva46m")
HERE = os.path.dirname(os.path.abspath(__file__))
PROFILE = os.path.expanduser("~/.alchemy/profiles/default/cloudflare.json")


def query(sql: str) -> list[dict]:
    values = json.load(open(PROFILE))["values"]
    env = {
        **os.environ,
        "CLOUDFLARE_API_TOKEN": values["access"],
        "CLOUDFLARE_ACCOUNT_ID": values["accountId"],
    }
    cmd = (
        "source ~/.nvm/nvm.sh >/dev/null && nvm use 24.22.0 >/dev/null && "
        f"pnpm dlx wrangler@4.40.0 d1 execute {DB} --remote --json --command \"$SQL\""
    )
    out = subprocess.run(
        ["bash", "-c", cmd],
        env={**env, "SQL": sql},
        cwd=HERE,
        capture_output=True,
        text=True,
        check=False,
    ).stdout
    start = out.find("[")
    return json.loads(out[start:])[0]["results"]


def quoted(ids: list[str]) -> str:
    return ",".join("'" + i.replace("'", "''") + "'" for i in ids)


def main() -> None:
    out_path, since_days, *patterns = sys.argv[1:]
    where = " or ".join(f"e.title like '%{p}%'" for p in patterns)
    events = query(
        f"select e.* from event e where e.merged_into is null and e.created_at > (strftime('%s','now')-{int(since_days)}*86400)*1000 and ({where})"
    )
    ids = [e["id"] for e in events]
    if not ids:
        print("no events")
        return
    q = quoted(ids)
    claims = query(f"select * from claim where event_id in ({q}) and superseded_by is null")
    claim_ids = [c["id"] for c in claims]
    assertions = []
    for i in range(0, len(claim_ids), 80):
        part = quoted(claim_ids[i : i + 80])
        assertions += query(
            "select a.id, a.claim_id, a.document_id, a.origin_group, a.bloc, a.actor_entity_id, a.actor_label, a.relay_chain, a.stance, a.span, a.span_english, a.provenance, s.name source_name, s.kind source_kind, d.url, d.title doc_title, d.published_at "
            f"from assertion a join source s on s.id=a.source_id join document d on d.id=a.document_id where a.claim_id in ({part})"
        )
    relations = query(
        f"select * from claim_relation where claim_id in (select id from claim where event_id in ({q}))"
    )
    roles = query(
        f"select ee.event_id, ee.role, en.id, en.name, en.type, en.qid, en.description, en.country from event_entity ee join entity en on en.id=ee.entity_id where ee.event_id in ({q})"
    )
    links = query(f"select * from event_link where from_event_id in ({q}) or to_event_id in ({q})")
    updates = query(f"select * from event_update where event_id in ({q}) order by created_at")
    json.dump(
        {
            "events": events,
            "claims": claims,
            "assertions": assertions,
            "claimRelations": relations,
            "roles": roles,
            "links": links,
            "updates": updates,
        },
        open(out_path, "w"),
        indent=1,
        ensure_ascii=False,
    )
    print(
        out_path,
        len(events),
        "events",
        len(claims),
        "claims",
        len(assertions),
        "assertions",
        len(roles),
        "roles",
        len(links),
        "links",
        len(updates),
        "updates",
    )


main()
