"""Print one fixture story's events and claims as a compact brief, for writing its editorial.

usage: python3 -I story_brief.py ../fixtures/records.json <story_id> [full]
Without "full", only central claims and claims with figures are listed.
"""
import json,sys,datetime,collections
d=json.load(open(sys.argv[1])); sid=sys.argv[2]; full=len(sys.argv)>3
src={s['id']:s for s in d['sources']}
by_claim=collections.defaultdict(list)
for a in d['assertions']: by_claim[a['claimId']].append(a)
ents={e['id']:e for e in d['entities']}
roles=collections.defaultdict(list)
for r in d['roles']: roles[r['eventId']].append(r)
for e in d['events']:
    if e['storyId']!=sid: continue
    print(f"\n## {e['id']} {datetime.datetime.fromtimestamp(e['timeStart']/1000,datetime.UTC):%Y-%m-%d} {e['timePrecision']} {'BG ' if e['background'] else ''}{'SCHED ' if e['scheduled'] else ''}{e['impact']} | {e['place']},{e['country']} | {e['headline']}")
    print('   roles:', '; '.join(f"{r['role']}={ents[r['entityId']]['name']}({r['entityId']})" for r in roles[e['id']]))
    for c in d['claims']:
        if c['eventId']!=e['id']: continue
        if not full and not c['central'] and not c['quantity']: continue
        q=c['quantity']; qs=f" Q[{q['value']} {q['bound']} {q['measure']}]" if q else ''
        who='; '.join(f"{a['stance'][0]}:{a['actorLabel']}@{src[a['sourceId']]['name']}/{src[a['sourceId']]['bloc']}" for a in by_claim[c['id']])
        print(f"  {c['id']} {c['label'] or '-'}{' C' if c['central'] else ''}{qs} :: {c['proposition']}  <{who}>")
